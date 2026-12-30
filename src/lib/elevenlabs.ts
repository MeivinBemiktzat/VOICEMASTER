/** ElevenLabs עם המפתח האישי של המשתמש. הבקשות יוצאות ישירות מהדפדפן לשרתי ElevenLabs בלבד. */
import { ApiCallError, abortedError, sleep, type ApiErrorKind, type RequestOptions } from "./geminiClient";
import { encodeWav, trimSilence, type PcmAudio } from "./audio/wav";
import { spokenLength } from "./audio/speechText";
import { dialogueUnits } from "./gemini";
import { directedUnits, judgeSpeech, produceAll, unitText, type Piece, type SpeechOptions, type SpeechPart, type SpeechResult, type SpeechUnit } from "./speechPipeline";
import type { SpeakerConfig, VoiceOption } from "./types";
import { measured } from "./usage";

const BASE = "https://api.elevenlabs.io/";
export const ELEVEN_PREFIX = "el:";
export const isElevenVoice = (voice: string) => voice.startsWith(ELEVEN_PREFIX);
const rawVoice = (voice: string) => voice.replace(/^el:/, "");
export const ELEVEN_MODEL = "eleven_v4";
const MODEL_KEY = "voicemaster_eleven_model", TUNE_KEY = "voicemaster_eleven_tuning";
export const getElevenModel = () => { try { return localStorage.getItem(MODEL_KEY) || ELEVEN_MODEL; } catch { return ELEVEN_MODEL; } };
export const setElevenModel = (id: string) => { localStorage.setItem(MODEL_KEY, id); window.dispatchEvent(new Event("voicemaster:models")); };
/** מודלים שמבינים הנחיות בסוגריים מרובעים. האחרים מקבלים כיוונון של הקול במקום. */
export const supportsTags = (model: string) => /_v[3-9]/.test(model) && !/_v2/.test(model);

export interface ElevenTuning { stability: number; similarity: number; style: number; speed: number; boost: boolean }
export const DEFAULT_TUNING: ElevenTuning = { stability: 0.5, similarity: 0.75, style: 0, speed: 1, boost: true };
export function getTuning(): ElevenTuning { try { return { ...DEFAULT_TUNING, ...JSON.parse(localStorage.getItem(TUNE_KEY) || "{}") }; } catch { return DEFAULT_TUNING; } }
export const setTuning = (value: ElevenTuning) => localStorage.setItem(TUNE_KEY, JSON.stringify(value));

function failure(status: number, data: any): ApiCallError {
  const detail = data?.detail, code = String(detail?.status || detail?.code || ""), message = String(detail?.message || (typeof detail === "string" ? detail : "") || `HTTP ${status}`);
  const make = (kind: ApiErrorKind, text: string) => new ApiCallError(`${code} ${message}`.trim(), text, status, kind);
  if (/quota_exceeded|insufficient_credits/.test(code) || status === 402) return make("quota", "נגמרו הקרדיטים בחשבון ElevenLabs. אפשר להמתין לחידוש החודשי, לשדרג את החבילה או לעבור ל-Gemini.");
  if (/missing_permissions/.test(code)) return make("auth", "למפתח של ElevenLabs אין הרשאה לפעולה הזו. ערכו את המפתח באתר ElevenLabs והפעילו את ההרשאה המתאימה.");
  if (/unusual_activity/.test(code)) return make("auth", "ElevenLabs חסמה את החבילה החינמית עבור החשבון הזה. נדרשת חבילה בתשלום.");
  if (status === 401 || status === 403) return make("auth", "מפתח ElevenLabs אינו תקין או שאין לו הרשאה. בדקו אותו בהגדרות.");
  if (status === 404 || /voice_not_found/.test(code)) return make("request", "הקול או המודל שנבחר אינו זמין עוד בחשבון ElevenLabs שלכם.");
  if (/model/.test(code)) return make("model", "המודל שנבחר אינו זמין בחשבון ElevenLabs שלכם. בחרו מודל אחר בהגדרות.");
  if (status === 429) return make("quota", "ElevenLabs עמוסה כרגע, או שנשלחו יותר מדי בקשות במקביל. נסו שוב בעוד רגע.");
  if (status === 400 || status === 422) return make("request", "ElevenLabs דחתה את הבקשה. בדקו את הטקסט, הקול והמודל.");
  return make(status >= 500 ? "server" : "request", "שירות ElevenLabs אינו זמין כרגע. נסו שוב בעוד כמה דקות.");
}

export async function elevenRequest(path: string, init: { method?: "GET" | "POST"; json?: unknown; form?: FormData; timeoutMs?: number }, opts: RequestOptions): Promise<Response> {
  const key = opts.elevenKey?.trim();
  if (!key) throw new ApiCallError("Missing ElevenLabs key", "לא הוגדר מפתח ElevenLabs. הוסיפו אותו בהגדרות.", undefined, "nokey");
  let last: ApiCallError | null = null;
  for (let attempt = 0; attempt < (opts.once ? 1 : 4); attempt++) {
    if (opts.signal?.aborted) throw abortedError();
    const controller = new AbortController(), abort = () => controller.abort(), timer = setTimeout(abort, init.timeoutMs ?? 180_000);
    opts.signal?.addEventListener("abort", abort, { once: true });
    try {
      const response = await fetch(BASE + path, {
        method: init.method ?? (init.json || init.form ? "POST" : "GET"), signal: controller.signal,
        headers: { "xi-api-key": key, ...(init.json ? { "Content-Type": "application/json" } : {}) }, body: init.form ?? (init.json ? JSON.stringify(init.json) : undefined),
      });
      if (response.ok) { const body = await response.blob(); return new Response(body, { headers: response.headers }); }
      last = failure(response.status, await response.json().catch(() => null));
      // עומס רגעי וריבוי בקשות במקביל חולפים. חוסר בקרדיטים לא.
      if (!(last.kind === "server" || (response.status === 429 && !/quota_exceeded/.test(last.message)))) throw last;
    } catch (error) {
      if (error instanceof ApiCallError) throw error;
      if (opts.signal?.aborted) throw abortedError();
      last = new ApiCallError(String(error), controller.signal.aborted ? "ElevenLabs לא השיבה בזמן." : "לא ניתן להתחבר ל-ElevenLabs. בדקו את החיבור לאינטרנט.", undefined, "network");
    } finally { clearTimeout(timer); opts.signal?.removeEventListener("abort", abort); }
    if (attempt < 3 && !opts.once) await sleep(1200 * 2 ** attempt, opts.signal);
  }
  throw last!;
}

// ───────────── קטלוג ─────────────

export interface ElevenModel { id: string; name: string; description: string; hebrew: boolean; maxChars: number; /** קרדיטים לתו */ rate: number; tts: boolean; voiceChange: boolean }
const memo = new Map<string, Promise<unknown>>();
function once<T>(name: string, opts: RequestOptions, load: () => Promise<T>): Promise<T> {
  const key = `${name}|${opts.elevenKey}`;
  let found = memo.get(key) as Promise<T> | undefined;
  if (!found) { found = load(); memo.set(key, found); found.catch(() => memo.delete(key)); }
  return found;
}
export const forgetEleven = () => memo.clear();

export const listElevenModels = (opts: RequestOptions) => once("models", opts, async (): Promise<ElevenModel[]> => {
  const data = await (await elevenRequest("v1/models", {}, opts)).json();
  return (Array.isArray(data) ? data : []).map((m: any): ElevenModel => ({
    id: String(m.model_id), name: String(m.name || m.model_id), description: String(m.description || ""), hebrew: (m.languages || []).some((l: any) => /^(he|heb|iw)\b/i.test(String(l?.language_id))),
    maxChars: Number(m.maximum_text_length_per_request) || 5000, rate: Number(m.model_rates?.character_cost_multiplier ?? m.token_cost_factor) || 1, tts: m.can_do_text_to_speech === true, voiceChange: m.can_do_voice_conversion === true,
  }));
});

const CATEGORY: Record<string, string> = { premade: "מובנה", cloned: "משוכפל", generated: "מעוצב", professional: "מקצועי", famous: "מוכר", high_quality: "איכות גבוהה" };
/** שמות הקולות שכבר נטענו, כדי להציג שם במקום מזהה גם אחרי רענון. */
const NAMES = "voicemaster_eleven_names";
let names: Record<string, string> | null = null;
export const knownVoiceName = (id: string) => { try { names ??= JSON.parse(localStorage.getItem(NAMES) || "{}") as Record<string, string>; } catch { names = {}; } return names[id]; };
const rememberNames = (list: VoiceOption[]) => { names = Object.fromEntries(list.map((v) => [v.id, v.name])); try { localStorage.setItem(NAMES, JSON.stringify(names)); } catch { /* אחסון חסום */ } };
export const listElevenVoices = (opts: RequestOptions) => once("voices", opts, async (): Promise<VoiceOption[]> => {
  const all: any[] = [];
  let token = "";
  for (let page = 0; page < 20; page++) {
    const data = await (await elevenRequest(`v2/voices?${new URLSearchParams({ page_size: "100", ...(token ? { next_page_token: token } : {}) })}`, {}, opts)).json();
    all.push(...(data.voices || []));
    token = data.has_more ? data.next_page_token || "" : "";
    if (!token) break;
  }
  const list = all.map((v): VoiceOption => {
    const labels = v.labels || {}, gender = String(labels.gender || "").toLowerCase();
    return {
      id: ELEVEN_PREFIX + v.voice_id, name: String(v.name || v.voice_id), previewUrl: /^https:/.test(v.preview_url || "") ? v.preview_url : undefined,
      gender: gender === "male" || gender === "female" ? gender : "neutral",
      description: [CATEGORY[v.category] ?? "", (v.verified_languages || []).some((l: any) => /^he/i.test(String(l?.language))) ? "עברית" : "", labels.descriptive || labels.description || labels.accent || ""].filter(Boolean).join(", ") || "ElevenLabs",
    };
  });
  rememberNames(list);
  return list;
});

export interface ElevenPlan { tier: string; used: number; limit: number; remaining: number; resetsAt?: number }
let plan: { key: string; at: number; value: ElevenPlan } | null = null;
/** יתרת הקרדיטים, כפי ש-ElevenLabs מדווחת. */
export async function elevenPlan(opts: RequestOptions, maxAge = 60_000): Promise<ElevenPlan> {
  if (plan && plan.key === opts.elevenKey && Date.now() - plan.at < maxAge) return plan.value;
  const d = await (await elevenRequest("v1/user/subscription", {}, { ...opts, once: true })).json(), used = Number(d.character_count) || 0, limit = Number(d.character_limit) || 0;
  const value = { tier: String(d.tier || ""), used, limit, remaining: Math.max(0, limit - used), resetsAt: Number(d.next_character_count_reset_unix) * 1000 || undefined };
  plan = { key: opts.elevenKey!, at: Date.now(), value };
  return value;
}

// ───────────── קריינות ─────────────

async function decodeAudio(blob: Blob): Promise<PcmAudio> {
  const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await blob.arrayBuffer()), samples = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) { const data = buffer.getChannelData(c); for (let i = 0; i < samples.length; i++) samples[i] += data[i] / buffer.numberOfChannels; }
  return { samples, sampleRate: buffer.sampleRate };
}
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** הסגנון שנבחר באתר, כהנחיה למודלים שמבינים תגים או ככיוונון לאחרים. */
function settingsFor(model: string, part?: SpeechPart) {
  const base = getTuning(), tune = part?.tune ?? {};
  // v3 מקבל שלוש דרגות יציבות בלבד: יצירתי, טבעי ויציב.
  if (/_v3/.test(model)) return { stability: Math.round(base.stability * 2) / 2 };
  if (supportsTags(model)) return { stability: base.stability, similarity_boost: base.similarity };
  return { stability: clamp(tune.stability ?? base.stability, 0, 1), similarity_boost: base.similarity, style: clamp(tune.style ?? base.style, 0, 1), speed: clamp((tune.speed ?? 1) * base.speed, 0.7, 1.2), use_speaker_boost: base.boost };
}
const tagged = (unit: SpeechUnit, style: string) => unit.map((p) => { const tag = p.eleven || style; return `${tag ? `[${tag}] ` : ""}${p.text}`; }).join(" ");
const elevenLimit = (model: string) => (supportsTags(model) ? 1200 : 1800);
export const elevenChunk = elevenLimit;

async function speak(unit: SpeechUnit, send: () => Promise<Blob>): Promise<Piece[]> {
  const text = unitText(unit).replace(/\[[^\]]*\]/g, " ");
  let audio = await decodeAudio(await send());
  // ניסיון נוסף אחד בלבד, כי כל ניסיון מחויב בקרדיטים.
  if (judgeSpeech(audio, text).level === "hard") {
    const again = await decodeAudio(await send());
    if (judgeSpeech(again, text).level !== "hard") audio = again;
    else throw new ApiCallError("Bad ElevenLabs output", "ElevenLabs החזירה אודיו חסר או שקט. נסו קול או מודל אחר.", undefined, "output");
  }
  return [{ audio: trimSilence(audio), gapAfter: 0 }];
}
async function creditCheck(chars: number, opts: RequestOptions, model: string) {
  const [current, models] = await Promise.all([elevenPlan(opts).catch(() => null), listElevenModels(opts).catch(() => [])]), rate = models.find((m) => m.id === model)?.rate ?? 1, needed = Math.ceil(chars * rate);
  if (current?.limit && needed > current.remaining) throw new ApiCallError("Not enough credits", `ההפקה דורשת כ-${needed.toLocaleString("he-IL")} קרדיטים, ונותרו ${current.remaining.toLocaleString("he-IL")} בחשבון ElevenLabs. קצרו את הטקסט או עברו ל-Gemini.`, undefined, "quota");
  return needed;
}
const result = async (kind: "narration" | "podcast", chars: number, model: string, opts: SpeechOptions, make: () => Promise<{ audio: PcmAudio; reused: number; units: number; timing: number[] }>): Promise<SpeechResult> => {
  const credits = await creditCheck(chars, opts, model);
  const { audio, reused, units, timing } = await measured({ kind: opts.kind ?? kind, provider: "elevenlabs", model }, make, (r) => ({ chars, seconds: Math.round((r.audio.samples.length / r.audio.sampleRate) * 10) / 10, cached: r.reused === r.units, tokensOut: Math.round(credits * (1 - r.reused / Math.max(1, r.units))) }));
  plan = null;
  return { blob: encodeWav(audio), duration: audio.samples.length / audio.sampleRate, model, reused, units, timing };
};

/** Gemini מקבל סגנון כתיאור; ב-ElevenLabs תיאור קצר הופך לתג בתחילת כל קטע. */
const styleTag = (style: string) => (style && !/^natural/.test(style) ? style.replace(/[\[\]\n]/g, " ").slice(0, 80) : "");

export async function elevenAudioCall(text: string, style: string, voice: string, options: SpeechOptions): Promise<SpeechResult> {
  if (!spokenLength(text)) throw new ApiCallError("Empty text", "אין טקסט להקראה.");
  const model = getElevenModel(), tags = supportsTags(model), id = rawVoice(voice), tag = styleTag(style);
  const units = directedUnits(text, elevenLimit(model), tags ? "eleven" : "none", !tags);
  return result("narration", units.reduce((n, u) => n + tagged(u.unit, tags ? tag : "").length, 0), model, options, async () => ({
    ...(await produceAll(units, (unit, index) => speak(unit, async () => {
      const body = {
        text: tags ? tagged(unit, tag) : unitText(unit), model_id: model, voice_settings: settingsFor(model, unit[0]),
        // הקשר לפני ואחרי שומר על רצף טבעי בין קטעים, במודלים שתומכים בכך.
        ...(tags ? {} : { previous_text: index ? unitText(units[index - 1].unit).slice(-300) : undefined, next_text: units[index + 1] ? unitText(units[index + 1].unit).slice(0, 300) : undefined }),
      };
      return (await elevenRequest(`v1/text-to-speech/${encodeURIComponent(id)}?output_format=mp3_44100_128`, { json: body }, options)).blob();
    }), { provider: "elevenlabs", model, voice: [id, tags ? tag : "", getTuning()] }, options)), units: units.length,
  }));
}

export async function elevenPodcastCall(script: string, style: string, speakers: [SpeakerConfig, SpeakerConfig], options: SpeechOptions): Promise<SpeechResult> {
  if (speakers[0].name === speakers[1].name) throw new ApiCallError("Duplicate speakers", "יש לתת שם שונה לכל דובר.");
  const model = getElevenModel(), tags = supportsTags(model), tag = tags ? styleTag(style) : "", voiceOf = (name?: string) => rawVoice(speakers.find((s) => s.name === name)?.voice ?? speakers[0].voice);
  // נקודת הקצה של דו-שיח קיימת במודלים עם תגים. באחרים כל תור מופק לבדו ומתחבר.
  const units = tags ? dialogueUnits(script, [speakers[0].name, speakers[1].name], 1200, "eleven") : dialogueUnits(script, [speakers[0].name, speakers[1].name], 1, "none");
  return result("podcast", units.reduce((n, u) => n + tagged(u.unit, tag).length, 0), model, options, async () => ({
    ...(await produceAll(units, (unit) => speak(unit, async () => (tags
      ? await elevenRequest("v1/text-to-dialogue?output_format=mp3_44100_128", { json: { model_id: model, inputs: unit.map((p) => ({ text: tagged([p], tag), voice_id: voiceOf(p.speaker) })), settings: settingsFor(model) } }, options)
      : await elevenRequest(`v1/text-to-speech/${encodeURIComponent(voiceOf(unit[0].speaker))}?output_format=mp3_44100_128`, { json: { text: unitText(unit), model_id: model, voice_settings: settingsFor(model, unit[0]) } }, options)).blob()),
    { provider: "elevenlabs", model, voice: [speakers.map((s) => s.voice), tag, getTuning()] }, options)), units: units.length,
  }));
}

// ───────────── כלים נוספים ─────────────

/** אפקט קולי לפי תיאור. בלי משך, המודל בוחר לבד. */
export const elevenSound = (prompt: string, seconds: number | undefined, opts: RequestOptions, loop = false) => measured({ kind: "sound", provider: "elevenlabs", model: "eleven_text_to_sound_v3" }, async () =>
  (await elevenRequest("v1/sound-generation?output_format=mp3_44100_128", { json: { text: prompt, model_id: "eleven_text_to_sound_v3", ...(seconds ? { duration_seconds: clamp(seconds, 0.5, 30) } : {}), ...(loop ? { loop: true } : {}) } }, opts)).blob());
export const elevenMusic = (prompt: string, seconds: number, opts: RequestOptions) => measured({ kind: "music", provider: "elevenlabs", model: "music_v2_5" }, async () =>
  (await elevenRequest("v1/music?output_format=mp3_44100_128", { json: { prompt: `Instrumental background music for a narrator, no vocals. ${prompt}`, model_id: "music_v2_5", music_length_ms: Math.round(clamp(seconds, 3, 600) * 1000), force_instrumental: true }, timeoutMs: 320_000 }, opts)).blob());
/** מנקה רעשי רקע ומשאיר רק את הדיבור. */
export const elevenIsolate = (audio: Blob, opts: RequestOptions) => measured({ kind: "voice", provider: "elevenlabs", model: "audio-isolation" }, async () => {
  const form = new FormData(); form.append("audio", audio, "audio.wav");
  return (await elevenRequest("v1/audio-isolation", { form, timeoutMs: 320_000 }, opts)).blob();
});
/** מחליף את הקול בהקלטה ושומר על הקצב ועל ההגשה. */
export const elevenChangeVoice = (audio: Blob, voice: string, opts: RequestOptions) => measured({ kind: "voice", provider: "elevenlabs", model: "eleven_voice_changer_v2" }, async () => {
  const form = new FormData(); form.append("audio", audio, "audio.wav"); form.append("model_id", "eleven_voice_changer_v2");
  return (await elevenRequest(`v1/voice-changer/${encodeURIComponent(rawVoice(voice))}?output_format=mp3_44100_128`, { form, timeoutMs: 320_000 }, opts)).blob();
});
export interface TimedText { text: string; segments: Array<{ start: number; end: number; text: string }> }
export const elevenTranscribe = (audio: Blob, language: string | undefined, seconds: number, opts: RequestOptions) => measured({ kind: "transcribe", provider: "elevenlabs", model: "scribe_v2" }, async (): Promise<TimedText> => {
  const form = new FormData(); form.append("file", audio, "audio.wav"); form.append("model_id", "scribe_v2"); if (language) form.append("language_code", language);
  const data = await (await elevenRequest("v1/speech-to-text", { form, timeoutMs: 320_000 }, opts)).json(), segments: TimedText["segments"] = [];
  for (const w of (data.words || []) as Array<{ text: string; start?: number; end?: number; type: string }>) {
    const last = segments[segments.length - 1];
    if (last && !(/[.!?…]\s*$/.test(last.text) && w.type === "word") && (w.end ?? 0) - last.start < 14) { last.text += w.text; last.end = w.end ?? last.end; }
    else if (w.text.trim()) segments.push({ start: w.start ?? 0, end: w.end ?? 0, text: w.text });
  }
  return { text: String(data.text || "").trim(), segments: segments.map((s) => ({ ...s, text: s.text.trim() })) };
}, () => ({ seconds }));
