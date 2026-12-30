/** החלק המשותף לכל ספקי הקריינות: חלוקה לקטעים, שימוש חוזר, התקדמות וחיבור. */
import type { RequestOptions } from "./geminiClient";
import { analyzeSpeech, joinSpeech, type PcmAudio } from "./audio/wav";
import { unitWords, wordTimes } from "./audio/captions";
import { parseDirections, type DirectedSegment } from "./audio/directions";
import { expectedDuration, halve, spokenLength, splitForSpeech } from "./audio/speechText";
import { readSpeech, reusesSpeech, speechKey, writeSpeech } from "./speechCache";
import { estimateMs, learnSpeed, type Provider } from "./usage";

export interface SpeechProgress {
  done: number; total: number; message: string;
  /** החלק מהטקסט שהושלם בפועל, 0 עד 1 */
  fraction?: number;
  startedAt?: number;
  /** הערכת הזמן הכולל, לפי הקצב שנמדד במכשיר הזה */
  expectedMs?: number;
}
export interface SpeechOptions extends RequestOptions {
  onProgress?: (progress: SpeechProgress) => void;
  /** להפיק הכול מחדש, גם קטעים שכבר הופקו */
  fresh?: boolean;
}
export interface SpeechResult { blob: Blob; duration: number; model: string; notice?: string; /** כמה מהקטעים נלקחו ממה שכבר הופק */ reused: number; units: number; /** זמן ההתחלה של כל מילה, לכתוביות */ timing?: number[] }

type Verdict = { level: "ok" | "soft" | "hard"; reason: string };
/** בודק שהאודיו אכן מכיל את כל הטקסט: לא ריק, לא שקט, לא קטוע ולא תקוע בלולאה. */
export function judgeSpeech(audio: PcmAudio, text: string): Verdict {
  const stats = analyzeSpeech(audio);
  const { min, max } = expectedDuration(text);
  if (!audio.samples.length || stats.duration < 0.08) return { level: "hard", reason: "empty" };
  if (stats.peak < 0.012 || stats.voiced < Math.min(0.12, min)) return { level: "hard", reason: "silent" };
  const content = stats.duration - stats.leadingSilence - stats.trailingSilence;
  if (content < min) return { level: "hard", reason: "truncated" };
  if (content > max) return { level: "hard", reason: "overlong" };
  if (stats.voiced < min * 0.6) return { level: "hard", reason: "mostly-silent" };
  // קצב גבוה מהרגיל: ייתכן שחסר סוף. נבדק בהמשך מול תמלול.
  const letters = spokenLength(text);
  if (letters >= 20 && letters / content > 14.5) return { level: "soft", reason: "fast" };
  // איטי פי שניים מהרגיל: ייתכן שהמודל הקריא את הטקסט פעמיים. נבדק מול תמלול.
  if (letters >= 24 && stats.voiced > 1.7 * (letters / 13)) return { level: "soft", reason: "repeated" };
  if (stats.abruptEnd) return { level: "soft", reason: "abrupt-end" };
  if (stats.longestGap > 4) return { level: "soft", reason: "long-gap" };
  return { level: "ok", reason: "ok" };
}

/** קטע בסגנון אחד. כמה קטעים יכולים לצאת בבקשה אחת. */
export interface SpeechPart extends Omit<DirectedSegment, "name"> { speaker?: string }
export type SpeechUnit = SpeechPart[];
export const unitText = (unit: SpeechUnit) => unit.map((p) => p.text).join(" ");
const letters = (unit: SpeechUnit) => spokenLength(unitText(unit));

/** מחלק טקסט עם הנחיות לבקשות. קטעים קצרים בסגנונות שונים נשלחים יחד כדי לחסוך בקשות. */
export function directedUnits(text: string, limit: number, bursts: "gemini" | "eleven" | "none", alone = false): Array<{ unit: SpeechUnit; gapAfter: number }> {
  const out: Array<{ unit: SpeechUnit; gapAfter: number }> = [];
  for (const { name: _name, ...segment } of parseDirections(text, bursts)) {
    splitForSpeech(segment.text, limit).forEach((chunk, index) => {
      const part = { ...segment, text: chunk.text }, last = out[out.length - 1];
      if (!alone && index === 0 && last && letters(last.unit) + spokenLength(chunk.text) <= limit * 0.8) { last.unit.push(part); last.gapAfter = chunk.gapAfter; }
      else out.push({ unit: [part], gapAfter: chunk.gapAfter });
    });
  }
  return out;
}
export function splitUnit(unit: SpeechUnit): [SpeechUnit, SpeechUnit] | null {
  if (unit.length > 1) { const mid = unit.length >> 1; return [unit.slice(0, mid), unit.slice(mid)]; }
  const parts = halve(unit[0].text);
  return parts && [[{ ...unit[0], text: parts[0] }], [{ ...unit[0], text: parts[1] }]];
}

export type Piece = { audio: PcmAudio; gapAfter: number };
/** מפיק את כל הקטעים, שניים במקביל. קטע שכבר הופק באותן הגדרות אינו נשלח שוב. */
export async function produceAll(
  units: Array<{ unit: SpeechUnit; gapAfter: number }>,
  produce: (unit: SpeechUnit, index: number) => Promise<Piece[]>,
  config: { provider: Provider; model: string; /** כל מה שמשפיע על הצליל, מלבד הטקסט */ voice: unknown; parallel?: number },
  opts: SpeechOptions
): Promise<{ audio: PcmAudio; reused: number; timing: number[] }> {
  const sizes = units.map((u) => letters(u.unit)), all = sizes.reduce((a, b) => a + b, 0) || 1, parallel = config.parallel ?? 2;
  const results: Piece[][] = new Array(units.length), keep = reusesSpeech();
  const keys = keep ? await Promise.all(units.map((u) => speechKey([1, config.model, config.voice, u.unit]))) : [];
  let reused = 0, spoken = 0, done = 0;
  if (keep && !opts.fresh) await Promise.all(keys.map(async (key, i) => {
    const audio = await readSpeech(key);
    if (audio) { results[i] = [{ audio, gapAfter: units[i].gapAfter }]; reused++; done++; spoken += sizes[i]; }
  }));
  const waiting = units.map((_, i) => i).filter((i) => !results[i]), startedAt = Date.now(), expectedMs = waiting.length ? estimateMs(config.provider, config.model, waiting.map((i) => sizes[i]), parallel) : 0;
  const report = () => opts.onProgress?.({ done, total: units.length, fraction: spoken / all, startedAt, expectedMs, message: units.length > 1 ? `הושלמו ${done} מתוך ${units.length} קטעים` : "מפיק ובודק את האודיו" });
  report();
  let next = 0, failed = false;
  const worker = async () => {
    while (next < waiting.length && !failed) {
      const index = waiting[next++], began = Date.now();
      try {
        const parts = await produce(units[index].unit, index);
        parts[parts.length - 1].gapAfter = units[index].gapAfter;
        results[index] = parts;
        learnSpeed(config.provider, config.model, sizes[index], Date.now() - began);
        if (keep) void writeSpeech(keys[index], parts.length > 1 ? joinSpeech(parts) : parts[0].audio);
        done++; spoken += sizes[index]; report();
      } catch (error) { failed = true; throw error; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, waiting.length) }, worker));
  const audio = joinSpeech(results.flat()), timing: number[] = [];
  let at = 0;
  results.forEach((pieces, i) => {
    const length = pieces.reduce((sum, p, n) => sum + p.audio.samples.length / p.audio.sampleRate + (i === results.length - 1 && n === pieces.length - 1 ? 0 : p.gapAfter), 0), rate = audio.sampleRate;
    timing.push(...wordTimes({ samples: audio.samples.subarray(Math.round(at * rate), Math.round((at + length) * rate)), sampleRate: rate }, unitWords(unitText(units[i].unit))).map((t) => Math.round((t + at) * 100) / 100));
    at += length;
  });
  return { audio, reused, timing };
}

/** אורך הקריינות וזמן היצירה, לפני שמתחילים. */
export function forecast(provider: Provider, model: string, text: string, limit: number): { letters: number; seconds: number; ms: number; requests: number } {
  const units = directedUnits(text, limit, "gemini", provider === "elevenlabs" && !/v3|v4/.test(model)), sizes = units.map((u) => letters(u.unit)), total = sizes.reduce((a, b) => a + b, 0);
  return { letters: total, seconds: total / 13, ms: sizes.length ? estimateMs(provider, model, sizes) : 0, requests: sizes.length };
}
