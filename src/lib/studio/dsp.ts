/** עיבודי אות טהורים. כל הפונקציות מקבלות ומחזירות ערוצים, בלי תלות בדפדפן. */
export type Channels = Float32Array[];

export const dbToGain = (db: number) => 10 ** (db / 20);
export const gainToDb = (gain: number) => 20 * Math.log10(Math.max(1e-6, gain));

/** מחולל אקראיות קבוע, כדי שההשמעה והייצוא יישמעו זהים. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const reverse = (ch: Channels): Channels => ch.map((c) => c.slice().reverse());

export function computePeaks(ch: Channels, rate: number, perSecond: number): Float32Array {
  const frames = ch[0]?.length ?? 0, out = new Float32Array(Math.max(1, Math.ceil((frames / rate) * perSecond)));
  for (const data of ch) {
    for (let p = 0; p < out.length; p++) {
      const end = Math.min(frames, Math.floor(((p + 1) * rate) / perSecond));
      let peak = out[p];
      for (let i = Math.floor((p * rate) / perSecond); i < end; i++) { const v = data[i] < 0 ? -data[i] : data[i]; if (v > peak) peak = v; }
      out[p] = Math.min(1, peak);
    }
  }
  return out;
}

export function resample(ch: Channels, ratio: number): Channels {
  if (Math.abs(ratio - 1) < 1e-6) return ch;
  return ch.map((data) => {
    const out = new Float32Array(Math.max(1, Math.floor(data.length / ratio)));
    for (let i = 0; i < out.length; i++) {
      const p = i * ratio, k = Math.floor(p), t = p - k;
      const a = data[k - 1] ?? data[k] ?? 0, b = data[k] ?? 0, c = data[k + 1] ?? b, d = data[k + 2] ?? c;
      out[i] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    }
    return out;
  });
}

/** מתיחת זמן בלי שינוי גובה (WSOLA). factor=2 מכפיל את האורך. */
export function timeStretch(ch: Channels, rate: number, factor: number): Channels {
  const frames = ch[0]?.length ?? 0;
  if (Math.abs(factor - 1) < 1e-3 || frames < rate * 0.05) return ch;
  const size = Math.round(rate * 0.046) & ~1, hop = size >> 1, search = Math.round(rate * 0.012);
  const total = Math.max(1, Math.round(frames * factor));
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  const mono = ch.length === 1 ? ch[0] : (() => { const m = new Float32Array(frames); for (const c of ch) for (let i = 0; i < frames; i++) m[i] += c[i]; return m; })();
  const out = ch.map(() => new Float32Array(total + size));
  const at = (i: number) => (i >= 0 && i < frames ? mono[i] : 0);
  let previous = 0;
  for (let pos = 0; pos < total; pos += hop) {
    const ideal = Math.round(pos / factor);
    let best = ideal;
    if (pos > 0) {
      const natural = previous + hop;
      let bestScore = -Infinity;
      const score = (candidate: number, step: number) => {
        let dot = 0, energy = 1e-6;
        for (let i = 0; i < hop; i += step) { const v = at(candidate + i); dot += v * at(natural + i); energy += v * v; }
        return dot / Math.sqrt(energy);
      };
      for (let d = -search; d <= search; d += 6) { const s = score(ideal + d, 6); if (s > bestScore) { bestScore = s; best = ideal + d; } }
      const coarse = best;
      bestScore = -Infinity;
      for (let d = -5; d <= 5; d++) { const s = score(coarse + d, 3); if (s > bestScore) { bestScore = s; best = coarse + d; } }
    }
    for (let c = 0; c < ch.length; c++) {
      const src = ch[c], dst = out[c];
      for (let i = 0; i < size; i++) {
        const k = best + i;
        // בחלון הראשון אין חפיפה מהקודם, ולכן החצי הראשון שלו נשאר מלא.
        if (k >= 0 && k < frames) dst[pos + i] += src[k] * (pos === 0 && i < hop ? 1 : window[i]);
      }
    }
    previous = best;
  }
  return out.map((data) => data.slice(0, total));
}

export function pitchShift(ch: Channels, rate: number, semitones: number, speed = 1): Channels {
  const ratio = 2 ** (semitones / 12);
  return resample(timeStretch(ch, rate, ratio / speed), ratio);
}

export function bitcrush(ch: Channels, bits: number, hold: number): Channels {
  const levels = 2 ** Math.max(1, bits - 1);
  return ch.map((data) => {
    const out = new Float32Array(data.length);
    let held = 0;
    for (let i = 0; i < data.length; i++) { if (i % hold === 0) held = Math.round(data[i] * levels) / levels; out[i] = held; }
    return out;
  });
}

/** שער רעש: סוגר קטעים שקטים מהסף, עם פתיחה מהירה וסגירה רכה. */
export function noiseGate(ch: Channels, rate: number, thresholdDb: number): Channels {
  const threshold = dbToGain(thresholdDb), frames = ch[0]?.length ?? 0;
  const attack = 1 - Math.exp(-1 / (rate * 0.003)), release = 1 - Math.exp(-1 / (rate * 0.09)), hold = Math.round(rate * 0.12);
  const out = ch.map(() => new Float32Array(frames));
  let envelope = 0, gain = 0, open = 0;
  for (let i = 0; i < frames; i++) {
    let level = 0;
    for (const c of ch) level = Math.max(level, Math.abs(c[i]));
    envelope = Math.max(level, envelope * 0.9995);
    if (envelope > threshold) open = hold; else if (open > 0) open--;
    gain += ((open > 0 ? 1 : 0) - gain) * (open > 0 ? attack : release);
    for (let c = 0; c < ch.length; c++) out[c][i] = ch[c][i] * gain;
  }
  return out;
}

export function stutter(ch: Channels, rate: number, slice: number, repeats: number): Channels {
  const frames = ch[0]?.length ?? 0, size = Math.min(Math.round(slice * rate), frames >> 1);
  if (size < 32) return ch;
  return ch.map((data) => {
    const out = new Float32Array(frames + size * (repeats - 1));
    for (let r = 0; r < repeats; r++) {
      for (let i = 0; i < size; i++) out[r * size + i] = data[i] * Math.min(1, i / 64, (size - i) / 64);
    }
    out.set(data.subarray(size), size * repeats);
    return out;
  });
}

export function glitch(ch: Channels, rate: number, density: number): Channels {
  const out = ch.map((c) => c.slice()), frames = ch[0]?.length ?? 0, random = seeded(7);
  for (let pos = 0; pos < frames; ) {
    const size = Math.round(rate * (0.03 + random() * 0.07));
    if (random() < density && pos > size) {
      const from = pos - size;
      for (let c = 0; c < ch.length; c++) for (let i = 0; i < size && pos + i < frames; i++) out[c][pos + i] = Math.round(ch[c][from + i] * 14) / 14;
    }
    pos += size * (random() < density ? 1 : 3);
  }
  return out;
}

export function crackle(ch: Channels, rate: number, level: number): Channels {
  const frames = ch[0]?.length ?? 0, random = seeded(23), noise = new Float32Array(frames);
  let hiss = 0;
  for (let i = 0; i < frames; i++) { hiss = hiss * 0.86 + (random() - 0.5) * 0.14; noise[i] = hiss * level * 0.5; }
  for (let n = Math.floor((frames / rate) * 9); n > 0; n--) {
    const at = Math.floor(random() * frames), amp = level * (0.3 + random() * 0.7), len = 20 + Math.floor(random() * 90);
    for (let i = 0; i < len && at + i < frames; i++) noise[at + i] += (random() - 0.5) * amp * (1 - i / len);
  }
  return ch.map((data) => data.map((v, i) => v + noise[i]));
}

/** רווח שמביא דיבור לעוצמה אחידה בלי לעבור את תקרת הפסגה. */
export function loudnessGain(ch: Channels, rate: number, targetDb = -18, ceilingDb = -1): number {
  const size = Math.round(rate * 0.05), frames = ch[0]?.length ?? 0, levels: number[] = [];
  let peak = 0;
  for (let at = 0; at < frames; at += size) {
    let sum = 0;
    const end = Math.min(frames, at + size);
    for (const c of ch) for (let i = at; i < end; i++) { sum += c[i] * c[i]; const v = Math.abs(c[i]); if (v > peak) peak = v; }
    levels.push(sum / ((end - at) * ch.length));
  }
  const top = Math.max(0, ...levels);
  const active = levels.filter((v) => v > top * 0.01);
  if (!active.length || peak < 1e-4) return 1;
  const rms = Math.sqrt(active.reduce((a, b) => a + b, 0) / active.length);
  return Math.min(dbToGain(targetDb) / rms, dbToGain(ceilingDb) / peak);
}

/** מוצא קטעי פעילות מתוך פסגות. משמש להסרת שקטים ולהנמכת מוזיקה. */
export function activeRegions(peaks: ArrayLike<number>, perSecond: number, options: { threshold?: number; /** הכפלת סף הרגישות */ scale?: number; minGap: number; pad: number; minLength?: number }): Array<[number, number]> {
  let max = 0;
  for (let i = 0; i < peaks.length; i++) max = Math.max(max, peaks[i]);
  const threshold = options.threshold ?? Math.max(0.008, max * 0.045) * (options.scale ?? 1);
  const regions: Array<[number, number]> = [];
  for (let i = 0; i < peaks.length; i++) {
    if (peaks[i] < threshold) continue;
    const start = Math.max(0, i / perSecond - options.pad), end = Math.min(peaks.length / perSecond, (i + 1) / perSecond + options.pad);
    const last = regions[regions.length - 1];
    if (last && start - last[1] < options.minGap) last[1] = Math.max(last[1], end); else regions.push([start, end]);
  }
  return regions.filter(([a, b]) => b - a >= (options.minLength ?? 0));
}

/** מרכך שריקות של ס ו-ש: מנמיך את הגבוהים רק ברגעים שבהם הם שולטים. */
export function deess(ch: Channels, rate: number, amount: number): Channels {
  const frames = ch[0]?.length ?? 0, k = Math.exp((-2 * Math.PI * 4500) / rate), attack = 1 - Math.exp(-1 / (rate * 0.001)), release = 1 - Math.exp(-1 / (rate * 0.05)), out = ch.map(() => new Float32Array(frames)), low = ch.map(() => 0);
  let high = 0, full = 0, gain = 1;
  for (let i = 0; i < frames; i++) {
    let h = 0, f = 0;
    const highs = ch.map((c, n) => { low[n] += (c[i] - low[n]) * (1 - k); const v = c[i] - low[n]; h = Math.max(h, Math.abs(v)); f = Math.max(f, Math.abs(c[i])); return v; });
    high += (h - high) * (h > high ? attack : release); full += (f - full) * (f > full ? attack : release);
    const wanted = high > 0.012 && high > full * 0.42 ? 1 - 0.8 * amount : 1;
    gain += (wanted - gain) * (wanted < gain ? attack : release);
    for (let n = 0; n < ch.length; n++) out[n][i] = low[n] + highs[n] * gain;
  }
  return out;
}

/** משווה את העוצמה לאורך ההקלטה, כשהדובר מתקרב ומתרחק מהמיקרופון. שקט נשאר שקט. */
export function level(ch: Channels, rate: number, amount: number): Channels {
  const size = Math.round(rate * 0.1), frames = ch[0]?.length ?? 0, count = Math.max(1, Math.ceil(frames / size)), rms = new Float32Array(count);
  for (let b = 0; b < count; b++) { let sum = 0; const end = Math.min(frames, (b + 1) * size); for (const c of ch) for (let i = b * size; i < end; i++) sum += c[i] * c[i]; rms[b] = Math.sqrt(sum / Math.max(1, (end - b * size) * ch.length)); }
  const top = Math.max(...rms), active = [...rms].filter((v) => v > top * 0.06);
  if (!active.length || top < 1e-4) return ch;
  const target = Math.sqrt(active.reduce((a, v) => a + v * v, 0) / active.length), gains = new Float32Array(count).fill(1);
  let last = 1;
  for (let b = 0; b < count; b++) {
    let sum = 0, n = 0;
    for (let j = Math.max(0, b - 8); j <= Math.min(count - 1, b + 8); j++) if (rms[j] > top * 0.06) { sum += rms[j] * rms[j]; n++; }
    // בהפסקות נשמר הרווח האחרון, כדי שרעש הרקע לא יעלה.
    if (n > 2) last = Math.min(4, Math.max(0.35, (target / Math.sqrt(sum / n)) ** amount));
    gains[b] = last;
  }
  const at = (i: number) => { const x = i / size - 0.5, b = Math.max(0, Math.min(count - 1, Math.floor(x))), n = Math.min(count - 1, b + 1), t = Math.max(0, Math.min(1, x - b)); return gains[b] * (1 - t) + gains[n] * t; };
  return ch.map((data) => data.map((v, i) => { const y = v * at(i); return Math.abs(y) > 0.89 ? Math.sign(y) * (0.89 + 0.11 * Math.tanh((Math.abs(y) - 0.89) / 0.11)) : y; }));
}

/** מוסיף קול נוסף בגובה אחר, לצד הקול המקורי. */
export function harmony(ch: Channels, rate: number, semitones: number, mix: number): Channels {
  const second = pitchShift(ch, rate, semitones);
  return ch.map((data, c) => data.map((v, i) => v * (1 - mix * 0.35) + (second[c][i] ?? 0) * mix * 0.9));
}

/** האטה עד עצירה, כמו סרט הקלטה שכבה. */
export function tapeStop(ch: Channels, rate: number, seconds: number): Channels {
  const frames = ch[0]?.length ?? 0, length = Math.min(frames, Math.round(seconds * rate)), from = frames - length;
  if (length < 64) return ch;
  return ch.map((data) => {
    const out = data.slice();
    let position = from;
    for (let i = 0; i < length; i++) {
      const speed = (1 - i / length) ** 1.3, k = Math.floor(position), t = position - k;
      out[from + i] = ((data[k] ?? 0) * (1 - t) + (data[k + 1] ?? 0) * t) * Math.min(1, speed * 5);
      position += speed;
    }
    return out;
  });
}
