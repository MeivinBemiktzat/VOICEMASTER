/** פעולות WAV/PCM טהורות, ללא תלות בדפדפן, כדי שאפשר יהיה לבדוק אותן ביחידות. */

export interface PcmAudio {
  /** דגימות מונו בטווח ‎-1..1 */
  samples: Float32Array;
  sampleRate: number;
}

export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  const result = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) result[i] = binary.charCodeAt(i);
  return result;
}

const tag = (bytes: Uint8Array, at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);

export function isWav(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && tag(bytes, 0) === "RIFF" && tag(bytes, 8) === "WAVE";
}

function pcm16ToMono(bytes: Uint8Array, channels: number): Float32Array {
  const frame = channels * 2;
  const frames = Math.floor(bytes.length / frame);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += view.getInt16(i * frame + c * 2, true);
    out[i] = sum / channels / 32768;
  }
  return out;
}

/**
 * קורא WAV לפי מבנה ה-chunks האמיתי. לא מניח כותרת של 44 בתים, וסובל שדות אורך
 * שגויים (0 או 0xFFFFFFFF) שמופיעים כשהקובץ נוצר בזרימה.
 */
export function decodeWav(bytes: Uint8Array): PcmAudio {
  if (!isWav(bytes)) throw new Error("Not a WAV file");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12, channels = 1, sampleRate = 24000, bits = 16, format = 1;
  while (offset + 8 <= bytes.length) {
    const id = tag(bytes, offset);
    const declared = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (id === "fmt ") {
      format = view.getUint16(start, true);
      channels = Math.max(1, view.getUint16(start + 2, true));
      sampleRate = view.getUint32(start + 4, true) || 24000;
      bits = view.getUint16(start + 14, true);
    } else if (id === "data") {
      const available = bytes.length - start;
      const size = declared === 0 || declared > available ? available : declared;
      if (bits !== 16 || (format !== 1 && format !== 0xfffe)) throw new Error(`Unsupported WAV encoding ${format}/${bits}`);
      return { samples: pcm16ToMono(bytes.subarray(start, start + size), channels), sampleRate };
    }
    offset = start + declared + (declared % 2);
  }
  throw new Error("WAV has no data chunk");
}

/** מפענח תשובת אודיו מ-Gemini: WAV מלא או PCM גולמי. */
export function decodeSpeechBytes(bytes: Uint8Array, mime = ""): PcmAudio {
  if (isWav(bytes)) return decodeWav(bytes);
  const rate = Number(/rate=(\d+)/i.exec(mime)?.[1]) || 24000;
  return { samples: pcm16ToMono(bytes, 1), sampleRate: rate };
}

export function encodeWavChannels(channels: Float32Array[], sampleRate: number): Blob {
  const count = channels.length, frames = channels[0]?.length ?? 0;
  const dataSize = frames * count * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)); };
  text(0, "RIFF"); view.setUint32(4, 36 + dataSize, true); text(8, "WAVE");
  text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * count * 2, true);
  view.setUint16(32, count * 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, dataSize, true);
  const pcm = new Int16Array(buffer, 44);
  for (let c = 0; c < count; c++) {
    const data = channels[c];
    for (let i = 0, p = c; i < frames; i++, p += count) {
      const s = data[i];
      pcm[p] = s >= 1 ? 32767 : s <= -1 ? -32768 : Math.round(s * 32767);
    }
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export const encodeWav = (audio: PcmAudio) => encodeWavChannels([audio.samples], audio.sampleRate);

export interface SpeechStats {
  duration: number;
  peak: number;
  /** משך הקטעים שיש בהם קול, בשניות */
  voiced: number;
  leadingSilence: number;
  trailingSilence: number;
  longestGap: number;
  /** הקובץ נגמר באמצע צליל חזק: סימן לקיטוע */
  abruptEnd: boolean;
}

const WINDOW = 0.02;

export function analyzeSpeech({ samples, sampleRate }: PcmAudio): SpeechStats {
  const size = Math.max(1, Math.round(sampleRate * WINDOW));
  const count = Math.ceil(samples.length / size);
  const rms = new Float32Array(count);
  let peak = 0;
  for (let w = 0; w < count; w++) {
    let sum = 0;
    const end = Math.min(samples.length, (w + 1) * size);
    for (let i = w * size; i < end; i++) {
      const v = samples[i];
      sum += v * v;
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
    }
    rms[w] = Math.sqrt(sum / Math.max(1, end - w * size));
  }
  const threshold = Math.max(0.003, peak * 0.02);
  let first = -1, last = -1, voiced = 0, gap = 0, longest = 0;
  for (let w = 0; w < count; w++) {
    if (rms[w] >= threshold) {
      if (first < 0) first = w; else if (gap > longest) longest = gap;
      last = w; voiced++; gap = 0;
    } else gap++;
  }
  const duration = samples.length / sampleRate;
  return {
    duration, peak,
    voiced: voiced * WINDOW,
    leadingSilence: first < 0 ? duration : first * WINDOW,
    trailingSilence: last < 0 ? duration : Math.max(0, duration - (last + 1) * WINDOW),
    longestGap: longest * WINDOW,
    abruptEnd: count > 2 && last >= count - 1 && rms[count - 1] > Math.max(0.03, peak * 0.22),
  };
}

/** מקצר שקט מיותר בקצוות ומשאיר מרווח נשימה טבעי. */
export function trimSilence(audio: PcmAudio, keep = 0.12): PcmAudio {
  const stats = analyzeSpeech(audio);
  if (!stats.voiced) return audio;
  const from = Math.max(0, Math.floor((stats.leadingSilence - keep) * audio.sampleRate));
  const to = Math.min(audio.samples.length, Math.ceil((stats.duration - stats.trailingSilence + keep) * audio.sampleRate));
  return { samples: audio.samples.slice(from, to), sampleRate: audio.sampleRate };
}

export function resampleLinear(audio: PcmAudio, rate: number): PcmAudio {
  if (audio.sampleRate === rate) return audio;
  const ratio = audio.sampleRate / rate;
  const out = new Float32Array(Math.floor(audio.samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const p = i * ratio, k = Math.floor(p), a = audio.samples[k] ?? 0, b = audio.samples[k + 1] ?? a;
    out[i] = a + (b - a) * (p - k);
  }
  return { samples: out, sampleRate: rate };
}

function speechLevel(samples: Float32Array): number {
  let sum = 0, n = 0;
  for (let i = 0; i < samples.length; i++) { const v = samples[i]; if (v > 0.01 || v < -0.01) { sum += v * v; n++; } }
  return n ? Math.sqrt(sum / n) : 0;
}

/** מחבר קטעי דיבור לקובץ אחד: עוצמה אחידה, קצוות רכים והפסקה מוגדרת בין הקטעים. */
export function joinSpeech(parts: Array<{ audio: PcmAudio; gapAfter: number }>): PcmAudio {
  if (!parts.length) throw new Error("Nothing to join");
  const rate = parts[0].audio.sampleRate;
  const items = parts.map((p, i) => ({ samples: resampleLinear(p.audio, rate).samples, gap: i < parts.length - 1 ? Math.round(p.gapAfter * rate) : 0 }));
  const levels = items.map((p) => speechLevel(p.samples)).filter((v) => v > 0).sort((a, b) => a - b);
  const target = levels[Math.floor(levels.length / 2)] || 0;
  const out = new Float32Array(items.reduce((sum, p) => sum + p.samples.length + p.gap, 0));
  let at = 0;
  for (const { samples, gap } of items) {
    const level = speechLevel(samples);
    let peak = 0;
    for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
    let gain = items.length > 1 && level && target ? Math.min(1.6, Math.max(0.62, target / level)) : 1;
    if (peak * gain > 0.98) gain = 0.98 / peak;
    const edge = Math.min(Math.round(rate * 0.004), samples.length >> 1);
    for (let i = 0; i < samples.length; i++) {
      const ramp = i < edge ? i / edge : i >= samples.length - edge ? (samples.length - 1 - i) / edge : 1;
      out[at + i] = samples[i] * gain * ramp;
    }
    at += samples.length + gap;
  }
  return { samples: out, sampleRate: rate };
}

/** האם b מתחיל באותו צליל בדיוק כמו a? משווה את עקומות העוצמה של שני הקטעים. */
function startsWith(b: PcmAudio, a: PcmAudio): boolean {
  if (a.sampleRate !== b.sampleRate || a.samples.length > b.samples.length * 1.01 || a.samples.length < a.sampleRate * 0.1) return false;
  const size = Math.round(a.sampleRate * 0.01), count = Math.floor(Math.min(a.samples.length, b.samples.length) / size);
  let ab = 0, aa = 0, bb = 0;
  for (let w = 0; w < count; w++) {
    let x = 0, y = 0;
    for (let i = w * size; i < (w + 1) * size; i++) { x += Math.abs(a.samples[i]); y += Math.abs(b.samples[i]); }
    ab += x * y; aa += x * x; bb += y * y;
  }
  return aa > 0 && bb > 0 && ab / Math.sqrt(aa * bb) > 0.985;
}
/** מסיר בלוקים שחוזרים על אודיו שכבר נמצא בבלוק אחר, כדי שחיבור הבלוקים לא ישמיע את הטקסט פעמיים. */
export const withoutRepeats = (blocks: PcmAudio[]): PcmAudio[] =>
  blocks.filter((block, i) => !blocks.some((other, j) => j !== i && startsWith(other, block) && (other.samples.length > block.samples.length || j > i)));
