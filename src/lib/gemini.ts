import type { ApiCallOptions, SpeakerConfig, VoiceOption } from "./types";
import { ApiCallError, abortedError, geminiRequest, sleep, type RequestOptions } from "./geminiClient";
import { analyzeSpeech, base64ToBytes, decodeSpeechBytes, encodeWav, joinSpeech, trimSilence, withoutRepeats, type PcmAudio } from "./audio/wav";
import { endingMatches, parseDialogue, spokenLength, spokenTwice } from "./audio/speechText";
import { voiceCatalog } from "./catalogs";
import { isDesigned, pinKey } from "./designedVoices";
import { directedUnits, judgeSpeech, produceAll, splitUnit, unitText, type Piece, type SpeechOptions, type SpeechResult, type SpeechUnit } from "./speechPipeline";
import { measured, speechCost, tokenCost } from "./usage";

export { ApiCallError, getHebrewApiError } from "./geminiClient";
export { judgeSpeech, type SpeechOptions, type SpeechProgress, type SpeechResult } from "./speechPipeline";

export const MODEL_TEXT = "gemini-3.5-flash-lite";
export const MODEL_AUDIO = "gemini-3.8-flash-tts";
/** סדר הנסיגה כשהמודל שנבחר חסום למפתח או שמכסתו היומית נגמרה. */
const TTS_FALLBACKS = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts", "gemini-3.1-flash-tts-preview"];

function selectedModel(storageKey: string, fallback: string): string {
  try { return localStorage.getItem(storageKey) || fallback; } catch { return fallback; }
}
export const getSelectedTtsModel = () => selectedModel("voicemaster_tts_model", MODEL_AUDIO);
export const getSelectedTextModel = () => selectedModel("voicemaster_text_model", MODEL_TEXT);
/** מודלי 3.8 ואילך עובדים ב-Interactions API; הוותיקים (2.5 ו-3.1) ב-generateContent. */
export const isModernTts = (model: string) => /^gemini-/.test(model) && !/^gemini-(2\.|3\.1-)/.test(model);

export function cleanGeneratedText(text: string): string {
  return String(text || "")
    .replace(/^[\s`*_#>-]+/gm, "")
    .replace(/[*#`]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const generatePath = (model: string) => `models/${encodeURIComponent(model)}:generateContent`;

/** שולח בקשת generateContent למודל השפה שנבחר בהגדרות. משמש גם את הסוכן. */
export function generateContent(payload: unknown, opts: RequestOptions, model = getSelectedTextModel()): Promise<any> {
  return measured({ kind: opts.kind ?? "text", provider: "gemini", model }, () => geminiRequest(generatePath(model), { body: payload, scope: model, timeoutMs: 120_000 }, opts), (data) => {
    const u = data?.usageMetadata, tokensIn = Number(u?.promptTokenCount) || 0, tokensOut = (Number(u?.candidatesTokenCount) || 0) + (Number(u?.thoughtsTokenCount) || 0);
    return { tokensIn, tokensOut, cost: tokenCost(model, tokensIn, tokensOut) };
  });
}

export function responseText(data: any): string {
  return (data?.candidates?.[0]?.content?.parts || []).filter((p: any) => !p?.thought).map((p: any) => p?.text || "").join("");
}

function requireText(data: any): string {
  const text = responseText(data).trim();
  if (text) return text;
  const reason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason || "EMPTY";
  throw new ApiCallError(`Empty text response: ${reason}`, "המודל לא החזיר טקסט. נסו לנסח אחרת או לבחור מודל אחר.", undefined, "output");
}

export async function geminiTextCall(prompt: string, opts: RequestOptions): Promise<string> {
  return cleanGeneratedText(requireText(await generateContent({ contents: [{ role: "user", parts: [{ text: prompt }] }] }, opts)));
}

/** תשובת JSON, בלי ניקוי Markdown שעלול לפגוע במבנה. */
export async function geminiJsonCall<T>(prompt: string, opts: RequestOptions): Promise<T> {
  const raw = requireText(await generateContent({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: "application/json" },
  }, opts));
  try { return JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as T; }
  catch { throw new ApiCallError("Invalid JSON", "המודל החזיר תשובה לא תקינה. נסו שוב.", undefined, "output"); }
}

// ───────────── קריינות ─────────────

const outputError = (reason: string) => new ApiCallError(`Bad TTS output: ${reason}`,
  "Google החזירה אודיו חסר או שקט גם אחרי כמה ניסיונות. נסו שוב, או בחרו קול או מודל אחר.", undefined, "output");

/** מתמלל רק את השניות האחרונות ובודק שסוף הטקסט אכן הוקרא. */
async function endingWasSpoken(audio: PcmAudio, text: string, opts: SpeechOptions): Promise<boolean | null> {
  try {
    const tail = { samples: audio.samples.slice(-Math.round(audio.sampleRate * 8)), sampleRate: audio.sampleRate };
    return endingMatches(text, await transcribeWith("gemini-transcribe-1", encodeWav(tail), { ...opts, once: true, onWait: undefined }));
  } catch (error) {
    if (error instanceof ApiCallError && error.kind === "aborted") throw error;
    return null;
  }
}

async function wasRepeated(audio: PcmAudio, text: string, opts: SpeechOptions): Promise<boolean> {
  try { return spokenTwice(text, await transcribeWith("gemini-transcribe-1", encodeWav(audio), { ...opts, once: true, onWait: undefined })) === true; }
  catch (error) {
    if (error instanceof ApiCallError && error.kind === "aborted") throw error;
    return false;
  }
}

/** מבין כמה גרסאות של אותו טקסט, זו שמשכה הקרוב ביותר לקצב דיבור טבעי. */
const naturalness = (audio: PcmAudio, text: string) =>
  Math.abs(Math.log(Math.max(0.05, analyzeSpeech(audio).voiced) / Math.max(0.05, spokenLength(text) / 13)));

/**
 * מפיק קטע אחד ומחזיר רק אודיו שעבר בדיקה. ניסיון שנכשל חוזר,
 * וקטע שנכשל פעמיים מתחלק לשניים, כי כך המודל משלים אותו.
 */
async function produceVerified(unit: SpeechUnit, request: (unit: SpeechUnit, attempt: number) => Promise<PcmAudio[]>, opts: SpeechOptions, depth = 0): Promise<Piece[]> {
  const text = unitText(unit);
  let doubled: PcmAudio | null = null;
  let fallback: PcmAudio | null = null;
  let reason = "empty";
  const shortDurations: number[] = [];
  for (let attempt = 0; attempt < 4; attempt++) {
    if (opts.signal?.aborted) throw abortedError();
    let candidates: PcmAudio[] = [];
    reason = "empty";
    try { candidates = await request(unit, attempt); }
    catch (error) {
      if (!(error instanceof ApiCallError) || error.kind !== "output") throw error;
      reason = error.message;
    }
    // הבלוק האחרון הוא התוצאה המלאה לפי התיעוד. מחברים בלוקים רק כשהוא לבדו חסר.
    if (candidates.length > 1 && judgeSpeech(candidates[0], text).level !== "hard" && await endingWasSpoken(candidates[0], text, opts) !== false) candidates = [candidates[0]];
    const judged = candidates
      .map((audio) => ({ audio, verdict: judgeSpeech(audio, text) }))
      .sort((a, b) => naturalness(a.audio, text) - naturalness(b.audio, text));
    const accept = (audio: PcmAudio) => [{ audio: trimSilence(audio), gapAfter: 0 }];
    const good = judged.find((j) => j.verdict.level === "ok");
    if (good) return accept(good.audio);
    const soft = judged.find((j) => j.verdict.level === "soft");
    if (soft?.verdict.reason === "repeated") {
      if (!await wasRepeated(soft.audio, text, opts)) return accept(soft.audio);
      reason = "repeated"; doubled ??= soft.audio;
    } else if (soft) {
      const complete = await endingWasSpoken(soft.audio, text, opts);
      if (complete && soft.verdict.reason === "fast") return accept(soft.audio);
      if (complete === false) soft.verdict = { level: "hard", reason: "truncated" };
      else {
        if (fallback) return accept(naturalness(fallback, text) < naturalness(soft.audio, text) ? fallback : soft.audio);
        fallback = soft.audio;
        continue;
      }
    }
    if (judged.length && reason !== "repeated") {
      reason = judged[0].verdict.reason;
      if (reason === "truncated" && !soft) shortDurations.push(analyzeSpeech(judged[0].audio).duration);
    }
    console.warn("[VoiceMaster][TTS] retry", JSON.stringify({ reason, attempt, letters: spokenLength(text) }));
    if (attempt >= 1 && depth < 4) {
      const halves = splitUnit(unit);
      if (halves) {
        const parts = [];
        for (const half of halves) parts.push(await produceVerified(half, request, opts, depth + 1));
        parts[0][parts[0].length - 1].gapAfter = 0.14;
        return parts.flat();
      }
    }
    // קטע זעיר שחוזר שוב ושוב באותו אורך הוא הקראה מהירה, לא קיטוע.
    if (shortDurations.length >= 3 && judged.length && Math.max(...shortDurations) - Math.min(...shortDurations) < 0.15 * Math.max(...shortDurations)) {
      return [{ audio: trimSilence(judged[0].audio), gapAfter: 0 }];
    }
    await sleep(500 * (attempt + 1), opts.signal);
  }
  if (fallback ?? doubled) return [{ audio: trimSilence((fallback ?? doubled)!), gapAfter: 0 }];
  throw outputError(reason);
}

async function interaction(model: string, payload: Record<string, unknown>, opts: RequestOptions, timeoutMs = 180_000): Promise<any> {
  let data = await geminiRequest("interactions", { body: { model, ...payload }, scope: model, timeoutMs }, opts);
  const pending = () => ["in_progress", "running", "pending"].includes(String(data?.status || "").toLowerCase());
  for (let i = 0; data?.id && pending() && i < 120; i++) {
    await sleep(1500, opts.signal);
    data = await geminiRequest(`interactions/${encodeURIComponent(data.id)}`, { method: "GET", scope: model }, opts);
  }
  const status = String(data?.status || "completed").toLowerCase();
  if (pending() || ["failed", "cancelled"].includes(status)) {
    throw new ApiCallError(data?.error?.message || `Interaction ${status}`, "Google לא השלימה את יצירת האודיו.", undefined, "output");
  }
  opts.onTokens?.(Number(data?.usage?.total_input_tokens) || 0, Number(data?.usage?.total_output_tokens) || 0);
  return data;
}

/** כל בלוקי האודיו בתשובה. output_audio קיים ב-SDK בלבד, וב-REST האודיו נמצא ב-steps. */
export function interactionAudio(data: any): Array<{ bytes: Uint8Array<ArrayBuffer>; mime: string }> {
  const blocks = (Array.isArray(data?.steps) ? data.steps : [])
    .filter((step: any) => step?.type === "model_output" || step?.type === "output")
    .flatMap((step: any) => step?.content || [])
    .filter((item: any) => item?.type === "audio" && item?.data);
  const list = blocks.length ? blocks : data?.output_audio?.data ? [data.output_audio] : [];
  return list.map((item: any) => ({ bytes: base64ToBytes(item.data), mime: String(item.mime_type || item.mimeType || "") }));
}

function speechCandidates(data: any): PcmAudio[] {
  const blocks = withoutRepeats(interactionAudio(data).map((b) => decodeSpeechBytes(b.bytes, b.mime)));
  if (!blocks.length) throw outputError(`no audio, status ${data?.status || "unknown"}`);
  // לפי התיעוד התוצאה הסופית היא הבלוק האחרון. אם הוא חלקי, בודקים גם את איחוד הבלוקים.
  const last = blocks[blocks.length - 1];
  return blocks.length === 1 ? [last] : [last, joinSpeech(blocks.map((audio) => ({ audio, gapAfter: 0 })))];
}

function legacyCandidates(data: any): PcmAudio[] {
  const candidate = data?.candidates?.[0];
  const parts = (candidate?.content?.parts || []).filter((p: any) => p?.inlineData?.data);
  const finish = String(candidate?.finishReason || "STOP");
  if (!parts.length) throw outputError(`no audio, finishReason ${finish}`);
  if (finish !== "STOP" && finish !== "FINISH_REASON_UNSPECIFIED") throw outputError(`finishReason ${finish}`);
  const blocks = withoutRepeats(parts.map((p: any) => decodeSpeechBytes(base64ToBytes(p.inlineData.data), String(p.inlineData.mimeType || ""))));
  return [blocks.length === 1 ? blocks[0] : joinSpeech(blocks.map((audio) => ({ audio, gapAfter: 0 })))];
}

async function legacyRequest(model: string, prompt: string, speechConfig: unknown, opts: RequestOptions): Promise<PcmAudio[]> {
  try {
    return legacyCandidates(await geminiRequest(generatePath(model), {
      body: { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig } },
      scope: model, timeoutMs: 180_000,
    }, opts));
  } catch (error) {
    // תקלה מוכרת במודלים הוותיקים: ניסיון להפיק טקסט במקום אודיו. ניסיון חוזר פותר אותה.
    if (error instanceof ApiCallError && error.status === 400 && /generate text|only be used for TTS|AUDIO/i.test(error.message)) throw outputError(error.message);
    throw error;
  }
}

const LEGACY_VOICES = new Set(voiceCatalog.map((v) => v.id));
const libraryGenders = new Map<string, string>();

function voiceForModel(voice: string, model: string): string {
  if (isModernTts(model) || LEGACY_VOICES.has(voice)) return voice;
  if (isDesigned(voice)) throw new ApiCallError(`Designed voice unavailable in ${model}`, "קול בעיצוב אישי פועל רק במודלי הקריינות Gemini 3.8. בחרו אחד מהם בהגדרות.", undefined, "request");
  const gender = libraryGenders.get(voice);
  if (gender === "male") return "Charon";
  if (gender === "female") return "Kore";
  throw new ApiCallError(`Voice ${voice} unavailable in ${model}`, "הקול שנבחר אינו זמין במודל הזה. בחרו קול אחר.", undefined, "request");
}

/** מריץ את ההפקה במודל שנבחר, ורק אם הוא חסום עובר למודל קריינות אחר ומדווח על כך. */
async function withModelFallback(kind: "narration" | "podcast", text: string, run: (model: string, opts: SpeechOptions) => Promise<{ audio: PcmAudio; reused: number; units: number; timing: number[] }>, options: SpeechOptions): Promise<SpeechResult> {
  const selected = getSelectedTtsModel();
  let firstError: unknown;
  for (const model of [selected, ...TTS_FALLBACKS.filter((m) => m !== selected)]) {
    let tokensIn = 0, tokensOut = 0;
    const opts = waitReporter({ ...options, onTokens: (i, o) => { tokensIn += i; tokensOut += o; } });
    try {
      const { audio, reused, units, timing } = await measured({ kind: options.kind ?? kind, provider: "gemini", model }, () => run(model, opts), (r) => {
        const seconds = r.audio.samples.length / r.audio.sampleRate, share = r.units ? 1 - r.reused / r.units : 1, chars = spokenLength(text);
        return { chars, seconds: Math.round(seconds * 10) / 10, tokensIn, tokensOut, cached: r.reused === r.units, cost: tokensOut ? tokenCost(model, tokensIn, tokensOut) : speechCost(model, chars * share, seconds * share) };
      });
      const duration = audio.samples.length / audio.sampleRate;
      return {
        blob: encodeWav(audio), duration, model, reused, units, timing,
        notice: model === selected ? undefined : `המודל ${selected} אינו זמין כרגע, ולכן הקריינות הופקה באמצעות ${model}.`,
      };
    } catch (error) {
      firstError ??= error;
      if (!(error instanceof ApiCallError) || !["model", "quota"].includes(error.kind) || opts.signal?.aborted) throw model === selected ? error : firstError;
    }
  }
  throw firstError;
}

const waitReporter = (opts: SpeechOptions): SpeechOptions => ({
  ...opts,
  onWait: (seconds) => opts.onProgress?.({ done: 0, total: 0, message: `ממתין לחידוש המכסה של Google (${seconds} שנ׳)` }),
});

/** כמה אותיות נשלחות בבקשה אחת */
export const geminiChunk = (model: string) => (isModernTts(model) ? 900 : 500);
const annotate = (unit: SpeechUnit, style: string) => unit.map((part) => ({
  type: "text", text: part.text,
  // לפי התיעוד: הטקסט מוקרא מילה במילה, והסגנון נשלח בנפרד לכל קטע.
  annotations: [{ type: "speech_metadata", ...(part.speaker ? { speaker: part.speaker } : {}), ...(part.style || style ? { style: part.style || style } : {}) }],
}));
/** המודלים הוותיקים מכירים הנחיות רק בתוך הטקסט, בסוגריים מרובעים ובאנגלית. */
const inlineDirections = (unit: SpeechUnit) => unit.map((p) => `${p.eleven ? `[${p.eleven}] ` : ""}${p.text}`).join(" ");
const SILENT = "Words in square brackets are silent performance directions for the text that follows them: act them, never read them aloud.";
const legacyHint = (text: string) => (/\[/.test(text) ? ` ${SILENT}` : "");

/** אם המודל דוחה כמה סגנונות בבקשה אחת, כל קטע נשלח לבדו. */
async function modernRequest(model: string, unit: SpeechUnit, style: string, speech: unknown, opts: SpeechOptions): Promise<PcmAudio[]> {
  const send = async (parts: SpeechUnit) => speechCandidates(await interaction(model, {
    input: [{ type: "user_input", content: annotate(parts, style) }], response_format: { type: "audio" }, generation_config: { speech_config: speech },
  }, opts));
  try { return await send(unit); }
  catch (error) {
    if (!(error instanceof ApiCallError) || error.status !== 400 || error.kind !== "request" || unit.length < 2) throw error;
    const parts: Piece[] = [];
    for (const part of unit) parts.push({ audio: trimSilence((await send([part]))[0]), gapAfter: 0.14 });
    return [joinSpeech(parts)];
  }
}

/** קריינות בקול אחד */
export async function geminiAudioCall(text: string, styleInstruction: string, voiceName: string, options: SpeechOptions): Promise<SpeechResult> {
  if (!spokenLength(text)) throw new ApiCallError("Empty text", "אין טקסט להקראה.");
  options = pinKey(voiceName, options);
  return withModelFallback("narration", text, async (model, opts) => {
    const modern = isModernTts(model), voice = voiceForModel(voiceName, model);
    const request = (unit: SpeechUnit, attempt: number) => modern
      ? modernRequest(model, unit, styleInstruction, [{ voice }], opts)
      : legacyRequest(model,
          `${attempt % 2 ? "Say" : "Read aloud"} the following transcript in Hebrew, word for word, without adding anything.${legacyHint(inlineDirections(unit))} Style: ${styleInstruction || "natural"}.\n\nTranscript:\n${inlineDirections(unit)}`,
          { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } }, opts);
    const units = directedUnits(text, geminiChunk(model), modern ? "gemini" : "eleven");
    return { ...(await produceAll(units, (unit) => produceVerified(unit, request, opts), { provider: "gemini", model, voice: [voice, styleInstruction] }, opts)), units: units.length };
  }, options);
}

/** מחלק תסריט לקבוצות של תורות דיבור. הנחיה בתסריט חלה עד סוף התור של אותו דובר. */
export function dialogueUnits(script: string, names: [string, string], limit: number, bursts: "gemini" | "eleven" | "none"): Array<{ unit: SpeechUnit; gapAfter: number }> {
  const parts = parseDialogue(script, names).flatMap((turn) => directedUnits(turn.text, limit, bursts, true).flatMap(({ unit }) => unit.map((p) => ({ ...p, speaker: turn.speaker }))));
  if (!parts.length) throw new ApiCallError("Empty script", "אין תסריט להקראה.");
  const groups: SpeechUnit[] = [];
  let size = 0;
  for (const part of parts) {
    const count = spokenLength(part.text);
    if (!groups.length || size + count > limit) { groups.push([]); size = 0; }
    groups[groups.length - 1].push(part);
    size += count;
  }
  return groups.map((unit) => ({ unit, gapAfter: 0.25 }));
}

/** פודקאסט: שני דוברים, לכל אחד קול משלו */
export async function geminiPodcastAudioCall(script: string, styleInstruction: string, speakers: [SpeakerConfig, SpeakerConfig], options: SpeechOptions): Promise<SpeechResult> {
  if (speakers[0].name === speakers[1].name) throw new ApiCallError("Duplicate speakers", "יש לתת שם שונה לכל דובר.");
  // קולות בעיצוב אישי אינם נתמכים בבקשה של שני דוברים, ולכן כל תור מופק לבדו ומתחבר.
  const apart = speakers.some((s) => isDesigned(s.voice));
  return withModelFallback("podcast", script, async (model, opts) => {
    const modern = isModernTts(model), voices = speakers.map((s) => ({ name: s.name, voice: voiceForModel(s.voice, model) }));
    const units = dialogueUnits(script, [speakers[0].name, speakers[1].name], apart ? 1 : geminiChunk(model), modern ? "gemini" : "eleven");
    const request = async (group: SpeechUnit) => {
      if (apart) { const { voice } = voices.find((v) => v.name === group[0].speaker) ?? voices[0]; return modernRequest(model, group.map(({ speaker: _speaker, ...part }) => part), styleInstruction, [{ voice }], pinKey(voice, opts)); }
      if (modern) return modernRequest(model, group, styleInstruction, { speakers: voices.map((v) => ({ speaker: v.name, voice: v.voice })) }, opts);
      const lines = group.map((part) => `${part.speaker}: ${inlineDirections([part])}`).join("\n");
      return legacyRequest(model,
        `Read aloud the following Hebrew conversation, word for word, without adding anything.${legacyHint(lines)} Style: ${styleInstruction || "natural"}.\n\n${lines}`,
        { multiSpeakerVoiceConfig: { speakerVoiceConfigs: voices.map((v) => ({ speaker: v.name, voiceConfig: { prebuiltVoiceConfig: { voiceName: v.voice } } })) } }, opts);
    };
    return { ...(await produceAll(units, (unit) => produceVerified(unit, request, opts), { provider: "gemini", model, voice: [voices, styleInstruction] }, opts)), units: units.length };
  }, options);
}

// ───────────── מוזיקה ותמלול ─────────────

/** יצירת מוזיקה במודלי Lyria. דורש מפתח בתשלום. */
export async function lyriaMusicCall(prompt: string, seconds: number, opts: RequestOptions): Promise<Blob> {
  const clip = seconds <= 32;
  const model = clip ? "lyria-3-clip-preview" : "lyria-4";
  const data = await measured({ kind: "music", provider: "gemini", model }, () => interaction(model, {
    input: `Instrumental background music only, no vocals, no singing, no speech. Leave room for a narrator. ${clip ? "" : `About ${Math.round(seconds)} seconds long. `}${prompt}`,
  }, opts, 320_000), () => ({ seconds, cost: clip ? 0.04 : 0.1 }));
  const audio = interactionAudio(data).pop();
  if (!audio) throw new ApiCallError("No music returned", "Lyria לא החזיר מוזיקה. נסו לשנות את התיאור.", undefined, "output");
  return new Blob([audio.bytes], { type: audio.mime || "audio/mpeg" });
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function transcribeWith(model: string, wav: Blob, opts: RequestOptions): Promise<string> {
  const data = await toBase64(wav), seconds = Math.round(wav.size / 3200) / 10;
  const result = await measured({ kind: opts.kind ?? "check", provider: "gemini", model }, () => interaction(model, {
    input: [{ type: "audio", data, mime_type: "audio/wav" }],
    generation_config: { transcription_config: { language_codes: ["he-IL"] } },
  }, { ...opts, onTokens: undefined }, 120_000), () => ({ seconds, cost: seconds * 0.0032 / 60 }));
  return (result?.steps || []).filter((s: any) => s?.type === "model_output").flatMap((s: any) => s.content || [])
    .filter((c: any) => c?.type === "text").map((c: any) => c.text || "").join("").trim();
}

/** תמלול דיבור (WAV). מודל התמלול הייעודי, ואם אינו זמין: מודל השפה שנבחר. */
export async function transcribeAudio(wav: Blob, opts: RequestOptions): Promise<string> {
  try {
    return await transcribeWith("gemini-transcribe-1", wav, { ...opts, once: true, kind: "transcribe" });
  } catch (error) {
    if (!(error instanceof ApiCallError) || ["aborted", "nokey", "auth"].includes(error.kind)) throw error;
  }
  const fallback = await generateContent({ contents: [{ role: "user", parts: [
    { text: "תמלל את ההקלטה מילה במילה בשפה שבה נאמרה. החזר רק את התמלול. אם אין בה דיבור, החזר מחרוזת ריקה." },
    { inlineData: { mimeType: "audio/wav", data: await toBase64(wav) } },
  ] }] }, { ...opts, kind: "transcribe" });
  return responseText(fallback).trim();
}

// ───────────── ספריית הקולות ─────────────

const libraryCache = new Map<string, Promise<VoiceOption[]>>();

/** ספריית הקולות המורחבת של Google, כולל מגדר מאומת. נטענת פעם אחת לכל מפתח. */
export function fetchGeminiVoiceLibrary(opts: ApiCallOptions): Promise<VoiceOption[]> {
  const cached = libraryCache.get(opts.currentApiKey);
  if (cached) return cached;
  const promise = loadVoiceLibrary(opts);
  libraryCache.set(opts.currentApiKey, promise);
  promise.catch(() => libraryCache.delete(opts.currentApiKey));
  return promise;
}

async function loadVoiceLibrary(opts: ApiCallOptions): Promise<VoiceOption[]> {
  const collected: any[] = [];
  let token = "";
  for (let page = 0; page < 10; page++) {
    const params = new URLSearchParams({ page_size: "1000", type: "prebuilt", ...(token ? { page_token: token } : {}) });
    const data = await geminiRequest(`voices?${params}`, { method: "GET", scope: "voices" }, opts);
    collected.push(...(data.voices || []));
    token = data.next_page_token || data.nextPageToken || "";
    if (!token) break;
  }
  return collected.flatMap((voice): VoiceOption[] => {
    const id = String(voice.id || voice.name || "").split("/").pop();
    if (!id) return [];
    const value = String(voice.gender || "").toLowerCase();
    const gender = value === "male" || value === "female" ? value : "neutral";
    libraryGenders.set(id, gender);
    return [{
      id, gender, pitch: voice.pitch || undefined,
      name: hebrewVoiceName(String(voice.display_name || voice.displayName || id)),
      description: hebrewVoiceStyle(String(voice.description || "")),
    }];
  });
}

export async function listModels(opts: ApiCallOptions): Promise<any[]> {
  const data = await geminiRequest("models?pageSize=1000", { method: "GET", scope: "models" }, opts);
  return Array.isArray(data.models) ? data.models : [];
}

const hebrewVoiceNames: Record<string, string> = {
  Fola: "פולה", Bodi: "בודי", Lumi: "לומי", Sola: "סולה",
  Koda: "קודה", Nika: "ניקה", Tavi: "טאבי", Kira: "קירה",
  Ludo: "לודו", Mako: "מאקו", Brio: "בריו", Jori: "ג'ורי",
  Rami: "ראמי", Enzo: "אנזו", Riko: "ריקו", Sami: "סאמי",
  Gero: "ג'רו", Neno: "ננו", Olin: "אולין", Daro: "דארו",
  Hali: "האלי", Arlo: "ארלו", Cleo: "קליאו", Finn: "פין",
  Enya: "אניה", Jett: "ג'ט", Knox: "נוקס", Cruz: "קרוז",
  Elio: "אליו", Tova: "טובה",
  Zephyr: "זפיר", Puck: "פאק", Charon: "קארון", Kore: "קורי",
  Fenrir: "פנריר", Leda: "לדה", Orus: "אורוס", Aoede: "אואדה",
  Callirrhoe: "קלירואה", Autonoe: "אוטונואה", Enceladus: "אנקלדוס",
  Iapetus: "יאפטוס", Umbriel: "אומבריאל", Algieba: "אלג'יבה",
  Despina: "דספינה", Erinome: "ארינומה", Algenib: "אלג'ניב",
  Rasalgethi: "ראסאלגטי", Laomedeia: "לאומדיה", Achernar: "אחרנר",
  Alnilam: "אלנילם", Schedar: "שדר", Gacrux: "גקרוקס",
  Pulcherrima: "פולכרימה", Achird: "אכירד", Zubenelgenubi: "זובנאלגנובי",
  Vindemiatrix: "וינדמיאטריקס", Sadachbia: "סדחביה",
  Sadaltager: "סדלטגר", Sulafat: "סולפאט",
};

function hebrewVoiceName(name: string): string {
  if (hebrewVoiceNames[name]) return hebrewVoiceNames[name];
  const map: Record<string, string> = {
    a: "א", b: "ב", c: "ק", d: "ד", e: "י", f: "פ", g: "ג", h: "ה",
    i: "י", j: "ג'", k: "ק", l: "ל", m: "מ", n: "נ", o: "ו", p: "פ",
    q: "ק", r: "ר", s: "ס", t: "ט", u: "ו", v: "ו", w: "ו", x: "קס",
    y: "י", z: "ז",
  };
  return name.toLowerCase().split("").map((letter) => map[letter] || letter).join("");
}

function hebrewVoiceStyle(description: string): string {
  const value = description.toLowerCase();
  const styles: Array<[string[], string]> = [
    [["quiet", "soft"], "שקט"], [["warm", "velvety"], "חמים"],
    [["gentle", "comforting", "soothing"], "עדין"], [["direct"], "ישיר"],
    [["clear", "crisp", "precise"], "ברור"], [["confident"], "בטוח"],
    [["energetic", "upbeat", "lively"], "נמרץ"], [["cool"], "קריר"],
    [["friendly", "approachable"], "ידידותי"], [["calm", "relaxed"], "רגוע"],
    [["professional", "poised"], "מקצועי"], [["helpful"], "מועיל"],
    [["colorful"], "ססגוני"], [["empathetic"], "אמפתי"],
    [["resonant"], "מהדהד"], [["light"], "קליל"],
  ];
  return styles.find(([words]) => words.some((word) => value.includes(word)))?.[1] || "ייחודי";
}
