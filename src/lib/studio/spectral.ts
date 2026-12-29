/** עיבודים במרחב התדר (STFT): ניקוי רעש, לחישה וקול רובוטי. פונקציות טהורות. */
import { seeded, type Channels } from "./dsp";

/** FFT במקום, באורך חזקה של 2. */
export function fft(re: Float32Array, im: Float32Array, inverse = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / size, half = size >> 1, stepR = Math.cos(angle), stepI = Math.sin(angle);
    for (let start = 0; start < n; start += size) {
      let wr = 1, wi = 0;
      for (let k = start; k < start + half; k++) {
        const m = k + half, xr = re[m] * wr - im[m] * wi, xi = re[m] * wi + im[m] * wr;
        re[m] = re[k] - xr; im[m] = im[k] - xi; re[k] += xr; im[k] += xi;
        const next = wr * stepR - wi * stepI; wi = wr * stepI + wi * stepR; wr = next;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

type Frame = (re: Float32Array, im: Float32Array, index: number) => void;
/** עובר על האות בחלונות חופפים, משנה את התדרים ומחבר בחזרה. בלי שינוי מוחזר האות המקורי. */
export function stft(data: Float32Array, size: number, change: Frame): Float32Array {
  const hop = size >> 2, half = size >> 1, window = new Float32Array(size), out = new Float32Array(data.length + size * 2), re = new Float32Array(size), im = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  for (let pos = -size + hop, index = 0; pos < data.length; pos += hop, index++) {
    for (let i = 0; i < size; i++) { const k = pos + i; re[i] = k >= 0 && k < data.length ? data[k] * window[i] : 0; im[i] = 0; }
    fft(re, im); change(re, im, index);
    // הצד השני של הספקטרום הוא תמונת ראי, כי האות ממשי.
    for (let i = 1; i < half; i++) { re[size - i] = re[i]; im[size - i] = -im[i]; }
    im[0] = im[half] = 0;
    fft(re, im, true);
    for (let i = 0; i < size; i++) out[pos + i + size] += re[i] * window[i] / 1.5;
  }
  return out.slice(size, size + data.length);
}

/** ערוצים זהים מחושבים פעם אחת, כדי לחסוך זמן בהקלטות מונו. */
function perChannel(ch: Channels, process: (data: Float32Array) => Float32Array): Channels {
  const same = ch.length === 2 && ch[0].every((v, i) => v === ch[1][i]), first = process(ch[0]);
  return ch.length === 1 ? [first] : [first, same ? first.slice() : process(ch[1])];
}
/** לומד את רעש הרקע מהרגעים השקטים ביותר בכל תדר, ומנמיך אותו. */
export function denoise(ch: Channels, strength: number): Channels {
  const size = 1024, half = size >> 1;
  return perChannel(ch, (data) => {
    // כמה מאות דגימות לאורך ההקלטה מספיקות כדי להכיר את הרעש.
    const sample: Float32Array[] = [], step = Math.max(size >> 1, Math.floor((data.length - size) / 500)), re = new Float32Array(size), im = new Float32Array(size);
    for (let pos = 0; pos + size <= data.length; pos += step) {
      for (let i = 0; i < size; i++) { re[i] = data[pos + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)); im[i] = 0; }
      fft(re, im);
      const m = new Float32Array(half + 1); let heard = false;
      for (let i = 0; i <= half; i++) { m[i] = Math.hypot(re[i], im[i]); heard ||= m[i] > 1e-3; }
      // שקט דיגיטלי מוחלט אינו מייצג רעש.
      if (heard) sample.push(m);
    }
    if (sample.length < 8) return data;
    const floor = new Float32Array(half + 1), energy = (m: Float32Array) => m.reduce((a, v) => a + v * v, 0), byEnergy = sample.map((m) => ({ m, e: energy(m) })).sort((a, b) => a.e - b.e), quiet = byEnergy.slice(0, Math.max(4, Math.floor(sample.length * 0.12)));
    // ההפסקות בדיבור מגלות את הרעש. בלי הפסקות אין ממה ללמוד, ולכן הניקוי עדין.
    const pauses = quiet[quiet.length - 1].e < byEnergy[Math.floor(byEnergy.length * 0.6)].e * 0.16;
    for (let i = 0; i <= half; i++) floor[i] = pauses ? (quiet.reduce((a, q) => a + q.m[i], 0) / quiet.length) * 1.6 : Math.min(...sample.map((m) => m[i]));
    const gain = new Float32Array(half + 1).fill(1), least = 1 - 0.94 * strength;
    return stft(data, size, (re, im) => {
      const next = new Float32Array(half + 1);
      for (let i = 0; i <= half; i++) { const m = Math.hypot(re[i], im[i]), ratio = floor[i] / (m + 1e-9); next[i] = Math.max(least, Math.min(1, 1 - strength * ratio * ratio)); }
      for (let i = 0; i <= half; i++) {
        // החלקה בין תדרים ובזמן, כדי שלא יישארו צפצופים בודדים.
        const near = (next[Math.max(0, i - 1)] + 2 * next[i] + next[Math.min(half, i + 1)]) / 4;
        gain[i] = near > gain[i] ? near : gain[i] * 0.78 + near * 0.22;
        re[i] *= gain[i]; im[i] *= gain[i];
      }
    });
  });
}

/** לחישה: שומר על צורת ההגיים ומבטל את תנודת מיתרי הקול. */
export function whisper(ch: Channels): Channels {
  const random = seeded(41);
  return perChannel(ch, (data) => stft(data, 512, (re, im) => { for (let i = 0; i <= 256; i++) { const m = Math.hypot(re[i], im[i]) * (i < 6 ? 0.15 : 1.5), phase = random() * 2 * Math.PI; re[i] = m * Math.cos(phase); im[i] = m * Math.sin(phase); } }));
}
/** קול חד-גוני: כל חלון מתחיל באותו מופע, ולכן הגובה קבוע. */
export function robotize(ch: Channels): Channels {
  return perChannel(ch, (data) => stft(data, 1024, (re, im) => { for (let i = 0; i <= 512; i++) { re[i] = Math.hypot(re[i], im[i]) * (i & 1 ? -1 : 1); im[i] = 0; } }));
}
