/** שכבת התמלול: במכשיר, Groq, Gemini או ElevenLabs. ברירת המחדל לקבצים היא במכשיר, בלי עלות. */
import { ApiCallError, abortedError, type RequestOptions } from "./geminiClient";
import { transcribeAudio as geminiTranscribe } from "./gemini";
import { elevenTranscribe, type TimedText } from "./elevenlabs";
import { encodeWav, resampleLinear } from "./audio/wav";
import { measured } from "./usage";

export type TranscribeEngine = "device" | "groq" | "gemini" | "elevenlabs";
export type { TimedText } from "./elevenlabs";
export const ENGINES: Array<{ value: TranscribeEngine; label: string; hint: string }> = [
  { value: "device", label: "במכשיר", hint: "פרטי וללא עלות. בפעם הראשונה המודל יורד ונשמר בדפדפן." },
  { value: "groq", label: "Groq", hint: "מהיר מאוד. דורש מפתח Groq." },
  { value: "gemini", label: "Gemini", hint: "עם מפתח ה-Gemini הקיים." },
  { value: "elevenlabs", label: "ElevenLabs", hint: "Scribe. דורש מפתח ElevenLabs." },
];
export interface DeviceModel { id: string; label: string; size: number; hint: string; gpu?: boolean }
export const DEVICE_MODELS: DeviceModel[] = [
  { id: "onnx-community/whisper-base", label: "מהיר", size: 77, hint: "מתאים להקלטות ברורות וקצרות" },
  { id: "onnx-community/whisper-small", label: "מאוזן", size: 249, hint: "מומלץ לעברית" },
  { id: "onnx-community/whisper-large-v3-turbo", label: "מדויק", size: 564, hint: "דורש כרטיס מסך שנתמך בדפדפן (WebGPU)", gpu: true },
];
export const GROQ_MODELS = [{ id: "whisper-large-v3-turbo", label: "Whisper Large V3 Turbo", hint: "מהיר וזול יותר" }, { id: "whisper-large-v3", label: "Whisper Large V3", hint: "מדויק יותר" }];
export const LANGUAGES = [{ value: "he", label: "עברית" }, { value: "yi", label: "יידיש" }, { value: "en", label: "אנגלית" }, { value: "fr", label: "צרפתית" }, { value: "ru", label: "רוסית" }, { value: "es", label: "ספרדית" }, { value: "", label: "זיהוי אוטומטי" }];

const KEYS = { file: "voicemaster_stt_file", mic: "voicemaster_stt_mic", device: "voicemaster_stt_device", groq: "voicemaster_stt_groq" };
const read = (key: string, fallback: string) => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
/** use: תמלול קבצים, או דיבור לסוכן */
export const getEngine = (use: "file" | "mic") => read(KEYS[use], use === "file" ? "device" : "gemini") as TranscribeEngine;
export const setEngine = (use: "file" | "mic", engine: TranscribeEngine) => localStorage.setItem(KEYS[use], engine);
export const getDeviceModel = () => DEVICE_MODELS.find((m) => m.id === read(KEYS.device, DEVICE_MODELS[1].id)) ?? DEVICE_MODELS[1];
export const setDeviceModel = (id: string) => localStorage.setItem(KEYS.device, id);
export const getGroqModel = () => read(KEYS.groq, GROQ_MODELS[0].id);
export const setGroqModel = (id: string) => localStorage.setItem(KEYS.groq, id);
export const hasWebGpu = async () => { try { return !!(await (navigator as any).gpu?.requestAdapter()); } catch { return false; } };

export interface TranscribeProgress { message: string; fraction?: number; text?: string }
interface Options extends RequestOptions { onProgress?: (progress: TranscribeProgress) => void; language?: string; device?: DeviceModel }

/** פותח קובץ שמע או וידאו וממיר אותו למונו ב-16kHz, הפורמט של כל מנועי התמלול. */
export async function toSpeechPcm(file: Blob): Promise<Float32Array<ArrayBuffer>> {
  let buffer: AudioBuffer;
  try { buffer = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await file.arrayBuffer()); }
  catch { throw new Error("הדפדפן לא הצליח לפתוח את הקובץ. נסו MP3, WAV, M4A, OGG או MP4."); }
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) { const data = buffer.getChannelData(c); for (let i = 0; i < mono.length; i++) mono[i] += data[i] / buffer.numberOfChannels; }
  return (buffer.sampleRate === 16000 ? mono : resampleLinear({ samples: mono, sampleRate: buffer.sampleRate }, 16000).samples) as Float32Array<ArrayBuffer>;
}

/** מחלק הקלטה ארוכה בנקודה השקטה ביותר ליד כל גבול, כדי לא לחתוך מילה. */
export function splitQuiet(samples: Float32Array, rate: number, seconds: number): Array<{ from: number; to: number }> {
  const parts: Array<{ from: number; to: number }> = [], size = seconds * rate, search = Math.min(20 * rate, size / 4), window = Math.round(rate * 0.2);
  let from = 0;
  while (samples.length - from > size) {
    let best = from + size, level = Infinity;
    for (let at = from + size - search; at < from + size; at += window) {
      let sum = 0;
      for (let i = at; i < at + window; i++) sum += Math.abs(samples[i]);
      if (sum <= level) { level = sum; best = at + (window >> 1); }
    }
    parts.push({ from, to: Math.round(best) }); from = Math.round(best);
  }
  parts.push({ from, to: samples.length });
  return parts;
}

let worker: Worker | null = null;
function onDevice(samples: Float32Array<ArrayBuffer>, opts: Options): Promise<TimedText> {
  const model = opts.device ?? getDeviceModel();
  return new Promise((resolve, reject) => {
    worker ??= new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
    const active = worker;
    // אי אפשר לעצור חישוב באמצע, ולכן ביטול סוגר את המנוע. המודל עצמו נשאר שמור בדפדפן.
    const stop = () => { active.terminate(); worker = null; finish(); reject(abortedError()); }, finish = () => { active.onmessage = null; active.onerror = null; opts.signal?.removeEventListener("abort", stop); };
    if (opts.signal?.aborted) return reject(abortedError());
    opts.signal?.addEventListener("abort", stop, { once: true });
    const broken = (message: string) => {
      console.error("[VoiceMaster][whisper]", message); active.terminate(); worker = null; finish();
      reject(new Error(/fetch|network|load|http|40[34]/i.test(message) ? "לא ניתן להוריד את מודל התמלול. ייתכן שהרשת חוסמת את huggingface.co. אפשר לבחור ספק תמלול אחר." : /memory|alloc|buffer/i.test(message) ? "אין מספיק זיכרון במכשיר למודל הזה. בחרו מודל קטן יותר." : "התמלול במכשיר נכשל. נסו מודל אחר או ספק תמלול אחר."));
    };
    active.onerror = (e) => broken(e.message);
    active.onmessage = ({ data }) => {
      if (data.type === "download") opts.onProgress?.({ message: `מוריד את המודל (${Math.round(data.loaded / 1e6)} מתוך ${Math.round(data.total / 1e6)} מ״ב)`, fraction: data.loaded / data.total });
      else if (data.type === "start") opts.onProgress?.({ message: "מתמלל במכשיר", fraction: 0 });
      else if (data.type === "progress") opts.onProgress?.({ message: "מתמלל במכשיר", fraction: data.fraction });
      else if (data.type === "text") opts.onProgress?.({ message: "מתמלל במכשיר", text: data.text });
      else if (data.type === "error") broken(data.message);
      else if (data.type === "result") { finish(); resolve({ text: data.text, segments: data.segments }); }
    };
    opts.onProgress?.({ message: "טוען את מנוע התמלול" });
    active.postMessage({ audio: samples, model: model.id, language: opts.language || undefined, gpu: !!model.gpu, rate: 16000 });
  });
}

function groqFailure(status: number, data: any): ApiCallError {
  const message = String(data?.error?.message || `HTTP ${status}`);
  if (status === 401 || status === 403) return new ApiCallError(message, "מפתח Groq אינו תקין או שאין לו הרשאה. בדקו אותו בהגדרות.", status, "auth");
  if (status === 429) return new ApiCallError(message, "הגעתם למגבלת השימוש של Groq. נסו שוב מאוחר יותר או בחרו ספק תמלול אחר.", status, "quota");
  if (status === 413) return new ApiCallError(message, "קטע השמע גדול מדי עבור Groq.", status, "request");
  if (status >= 500) return new ApiCallError(message, "שירות Groq אינו זמין כרגע. נסו שוב בעוד כמה דקות.", status, "server");
  return new ApiCallError(message, "Groq דחתה את הבקשה. נסו קובץ אחר או מודל אחר.", status, "request");
}
export async function groqTranscribe(wav: Blob, seconds: number, opts: Options): Promise<TimedText> {
  const key = opts.groqKey?.trim(), model = getGroqModel();
  if (!key) throw new ApiCallError("Missing Groq key", "לא הוגדר מפתח Groq. הוסיפו אותו בהגדרות.", undefined, "nokey");
  return measured({ kind: "transcribe", provider: "groq", model }, async () => {
    const form = new FormData();
    form.append("file", wav, "audio.wav"); form.append("model", model); form.append("response_format", "verbose_json"); form.append("temperature", "0");
    if (opts.language) form.append("language", opts.language);
    let response: Response;
    try { response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: opts.signal }); }
    catch { if (opts.signal?.aborted) throw abortedError(); throw new ApiCallError("network", "לא ניתן להתחבר ל-Groq. בדקו את החיבור לאינטרנט.", undefined, "network"); }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw groqFailure(response.status, data);
    return { text: String(data?.text || "").trim(), segments: (data?.segments || []).map((s: any) => ({ start: Number(s.start) || 0, end: Number(s.end) || 0, text: String(s.text || "").trim() })) };
  }, () => ({ seconds, cost: (Math.max(10, seconds) / 3600) * (model === "whisper-large-v3" ? 0.111 : 0.04) }));
}
/** בודק שמפתח Groq תקין, בלי לצרוך תמלול. */
export async function checkGroqKey(key: string): Promise<void> {
  let response: Response;
  try { response = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${key.trim()}` } }); } catch { throw new Error("לא ניתן להתחבר ל-Groq כדי לבדוק את המפתח."); }
  if (!response.ok) throw groqFailure(response.status, await response.json().catch(() => null));
}

export function engineReady(engine: TranscribeEngine, opts: RequestOptions): boolean {
  return engine === "device" || !!(engine === "groq" ? opts.groqKey : engine === "elevenlabs" ? opts.elevenKey : opts.currentApiKey);
}

export async function transcribe(engine: TranscribeEngine, samples: Float32Array<ArrayBuffer>, opts: Options): Promise<TimedText> {
  const seconds = samples.length / 16000;
  if (engine === "device") return measured({ kind: "transcribe", provider: "device", model: (opts.device ?? getDeviceModel()).id.split("/").pop()! }, () => onDevice(samples, opts), () => ({ seconds: Math.round(seconds), cost: 0 }));
  if (!engineReady(engine, opts)) throw new ApiCallError("Missing key", `לא הוגדר מפתח ל-${ENGINES.find((e) => e.value === engine)?.label}. הוסיפו אותו בהגדרות.`, undefined, "nokey");
  // 9 דקות של WAV ב-16kHz הן כ-17 מ"ב, מתחת לתקרה של כל הספקים.
  const parts = splitQuiet(samples, 16000, engine === "gemini" ? 300 : 540), all: TimedText = { text: "", segments: [] };
  for (const [i, part] of parts.entries()) {
    opts.onProgress?.({ message: parts.length > 1 ? `מתמלל חלק ${i + 1} מתוך ${parts.length}` : "מתמלל", fraction: parts.length > 1 ? i / parts.length : undefined, text: all.text || undefined });
    const wav = encodeWav({ samples: samples.slice(part.from, part.to), sampleRate: 16000 }), offset = part.from / 16000, length = (part.to - part.from) / 16000;
    const result: TimedText = engine === "groq" ? await groqTranscribe(wav, length, opts) : engine === "elevenlabs" ? await elevenTranscribe(wav, opts.language, length, opts) : { text: await geminiTranscribe(wav, opts), segments: [] };
    all.text = [all.text, result.text].filter(Boolean).join("\n");
    all.segments.push(...(result.segments.length ? result.segments.map((s) => ({ ...s, start: s.start + offset, end: s.end + offset })) : result.text ? [{ start: offset, end: offset + length, text: result.text }] : []));
  }
  return all;
}

const stamp = (t: number, comma: boolean) => { const ms = Math.max(0, Math.round(t * 1000)), p = (n: number, l = 2) => String(n).padStart(l, "0"); return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${comma ? "," : "."}${p(ms % 1000, 3)}`; };
export const toSrt = (segments: TimedText["segments"]) => segments.map((s, i) => `${i + 1}\n${stamp(s.start, true)} --> ${stamp(Math.max(s.end, s.start + 0.3), true)}\n${s.text}\n`).join("\n");
export const toVtt = (segments: TimedText["segments"]) => `WEBVTT\n\n${segments.map((s) => `${stamp(s.start, false)} --> ${stamp(Math.max(s.end, s.start + 0.3), false)}\n${s.text}\n`).join("\n")}`;
