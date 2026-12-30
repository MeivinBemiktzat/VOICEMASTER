/**
 * תזמון המילים של קריינות. הספקים אינם מחזירים זמנים, ולכן התזמון מחושב מהאודיו עצמו:
 * המילים נפרסות רק על פני הזמן שבו נשמע דיבור, ומיושרות להפסקות שאחרי סימני פיסוק.
 */
import { listDirections } from "./directions";
import type { PcmAudio } from "./wav";

export interface Word { start: number; end: number }
/** המילים המוקראות ומיקומן בטקסט המקורי. הנחיות בסוגריים, ובתסריט גם שמות הדוברים, אינם מוקראים. */
export function spokenWords(text: string, speakers = false): Word[] {
  const skip = listDirections(text).map((d) => [d.start, d.end] as const);
  if (speakers) for (const m of text.matchAll(/^[ \t]*[^:\n]{1,40}:(?=[ \t])/gm)) skip.push([m.index!, m.index! + m[0].length]);
  let masked = text;
  for (const [a, b] of skip) masked = masked.slice(0, a) + " ".repeat(b - a) + masked.slice(b);
  return [...masked.matchAll(/\S+/g)].filter((m) => /[\p{L}\p{N}]/u.test(m[0])).map((m) => ({ start: m.index!, end: m.index! + m[0].length }));
}
/** תגי צליל של הספק אינם מילים. */
export const unitWords = (text: string) => (text.replace(/<[^<>\n]{1,30}>/g, " ").replace(/\[[^\[\]\n]{1,80}\]/g, " ").match(/\S+/g) ?? []).filter((w) => /[\p{L}\p{N}]/u.test(w));

/** כמה זמן בערך לוקח לומר מילה. ספרה נאמרת כמילה שלמה. */
const weight = (word: string) => { const plain = word.replace(/[\u0591-\u05C7]/g, ""), digits = (plain.match(/\p{N}/gu) ?? []).length; return 1 + ((plain.match(/\p{L}/gu) ?? []).length) + digits * 4; };
const FRAME = 0.01;

/** זמן ההתחלה של כל מילה, בשניות מתחילת האודיו. */
export function wordTimes({ samples, sampleRate }: PcmAudio, words: string[]): number[] {
  if (!words.length) return [];
  const size = Math.max(1, Math.round(sampleRate * FRAME)), count = Math.max(1, Math.floor(samples.length / size)), level = new Float32Array(count);
  let peak = 0;
  for (let f = 0; f < count; f++) { let sum = 0; for (let i = f * size; i < (f + 1) * size; i++) sum += samples[i] * samples[i]; level[f] = Math.sqrt(sum / size); peak = Math.max(peak, level[f]); }
  const floor = Math.max(0.004, peak * 0.06), spoken = new Float32Array(count + 1), gaps: Array<{ from: number; to: number }> = [];
  for (let f = 0, quiet = 0; f <= count; f++) {
    const silent = f < count && level[f] < floor;
    if (f < count) spoken[f + 1] = spoken[f] + (silent ? 0 : 1);
    if (silent) quiet++; else { if (quiet >= 14 && f < count && f > quiet) gaps.push({ from: f - quiet, to: f }); quiet = 0; }
  }
  const total = spoken[count], weights = words.map(weight), sums = [0]; for (const w of weights) sums.push(sums[sums.length - 1] + w);
  if (!total) return words.map((_, i) => (sums[i] / sums[words.length]) * count * FRAME);
  /** המסגרת הראשונה שבה הצטבר די דיבור */
  const frameAt = (amount: number) => { let lo = 0, hi = count; while (lo < hi) { const mid = (lo + hi) >> 1; if (spoken[mid + 1 > count ? count : mid + 1] > amount) hi = mid; else lo = mid + 1; } return Math.min(lo, count - 1); };
  // עוגנים: מילה שאחרי סימן פיסוק מתחילה כשנגמרת ההפסקה הקרובה למקום הצפוי.
  const anchors = [{ word: 0, amount: 0 }];
  let used = -1;
  for (let i = 1; i < words.length; i++) {
    const strong = /[.!?…:]["'”׳״)]*$/.test(words[i - 1]);
    if (!strong && !/[,;–-]["'”׳״)]*$/.test(words[i - 1])) continue;
    const last = anchors[anchors.length - 1], rate = (total - last.amount) / (sums[words.length] - sums[last.word]), expected = last.amount + (sums[i] - sums[last.word]) * rate;
    const reach = Math.max(25, (sums[i] - sums[last.word]) * rate * 0.3); let best = -1, score = Infinity;
    for (let g = used + 1; g < gaps.length; g++) {
      const length = gaps[g].to - gaps[g].from, off = Math.abs(spoken[gaps[g].from] - expected);
      if (off > reach || (strong && length < 20)) continue;
      const value = off - Math.min(60, length) * 0.8;
      if (value < score) { score = value; best = g; }
    }
    if (best >= 0) { used = best; anchors.push({ word: i, amount: spoken[gaps[best].from] }); }
  }
  anchors.push({ word: words.length, amount: total });
  const times: number[] = [];
  for (let a = 0; a < anchors.length - 1; a++) {
    const from = anchors[a], to = anchors[a + 1];
    for (let i = from.word; i < to.word; i++) times.push(frameAt(from.amount + ((sums[i] - sums[from.word]) / (sums[to.word] - sums[from.word])) * (to.amount - from.amount)) * FRAME);
  }
  return times.map((t) => Math.round(t * 100) / 100);
}

/** המילה שנשמעת עכשיו, או -1 לפני הראשונה. אם מספר המילים אינו זהה (למשל אחרי ניקוי סימנים), המיקום מותאם יחסית. */
export function wordAt(times: number[], time: number, count: number): number {
  let lo = 0, hi = times.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid] <= time + 0.04) lo = mid + 1; else hi = mid; }
  const index = lo - 1;
  return index < 0 || !count ? -1 : times.length === count ? index : Math.min(count - 1, Math.round((index / Math.max(1, times.length - 1)) * (count - 1)));
}
export const timeOfWord = (times: number[], index: number, count: number) => times[times.length === count ? index : Math.round((index / Math.max(1, count - 1)) * (times.length - 1))] ?? 0;

/** קובץ כתוביות SRT מתוך הזמנים המחושבים. */
export function captionsToSrt(text: string, times: number[], duration: number, speakers = false): string {
  const words = spokenWords(text, speakers), stamp = (s: number) => { const ms = Math.max(0, Math.round(s * 1000)); return `${[ms / 3_600_000, (ms / 60_000) % 60, (ms / 1000) % 60].map((v) => String(Math.floor(v)).padStart(2, "0")).join(":")},${String(ms % 1000).padStart(3, "0")}`; };
  const lines: Array<[number, number]> = [];
  for (let from = 0, i = 0; i < words.length; i++) { const line = text.slice(words[from].start, words[i].end); if (i === words.length - 1 || /[.!?…]["'”׳״)]*$/.test(line) || line.length > 42 || /\n/.test(text.slice(words[i].end, words[i + 1].start))) { lines.push([from, i]); from = i + 1; } }
  return lines.map(([a, b], n) => { const start = timeOfWord(times, a, words.length), end = b + 1 < words.length ? timeOfWord(times, b + 1, words.length) : duration; return `${n + 1}\n${stamp(start)} --> ${stamp(Math.max(start + 0.3, Math.min(end, start + 8)))}\n${words.slice(a, b + 1).map((w) => text.slice(w.start, w.end)).join(" ")}\n`; }).join("\n");
}
