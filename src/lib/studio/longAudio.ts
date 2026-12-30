/**
 * קריאת קבצים ארוכים בחלקים. קובץ מפוענח שוקל כ-21 מ״ב לכל דקה, ולכן שעה אחת במלואה לא נכנסת לזיכרון.
 * כאן מפענחים רק את החלק הדרוש, וכמה חלקים אחרונים נשמרים.
 */
import type { InputAudioTrack } from "mediabunny";
import { computePeaks } from "./dsp";

/** ממש כמו קצב האולפן */
const RATE = 44100;
/** מאורך זה המקור נקרא בחלקים */
export const LONG_SECONDS = 240, PIECE = 20;
const CACHE = 14;

export interface LongReader { duration: number; read: (from: number, to: number) => Promise<AudioBuffer>; peaks: (perSecond: number, onProgress?: (fraction: number) => void) => Promise<Float32Array> }
const readers = new WeakMap<Blob, Promise<LongReader | null>>();

async function toRate(channels: Float32Array[], rate: number, skip: number, length: number): Promise<AudioBuffer> {
  const out = Math.max(1, Math.round(length * RATE));
  if (rate === RATE) {
    const buffer = new AudioBuffer({ numberOfChannels: channels.length, length: out, sampleRate: RATE }), at = Math.round(skip * RATE);
    channels.forEach((c, i) => buffer.copyToChannel(c.subarray(at, at + out) as Float32Array<ArrayBuffer>, i));
    return buffer;
  }
  const ctx = new OfflineAudioContext(channels.length, out, RATE), source = ctx.createBufferSource(), input = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate: rate });
  channels.forEach((c, i) => input.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  source.buffer = input; source.connect(ctx.destination); source.start(0, skip);
  return ctx.startRendering();
}

async function openReader(blob: Blob): Promise<LongReader | null> {
  const { ALL_FORMATS, AudioBufferSink, BlobSource, Input } = await import("mediabunny");
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  let track: InputAudioTrack | null;
  try { track = await input.getPrimaryAudioTrack(); if (!track || !await track.canDecode()) return null; } catch { return null; }
  const sink = new AudioBufferSink(track), first = Math.max(0, await track.getFirstTimestamp()), duration = await track.computeDuration() - first, rate = track.sampleRate, count = Math.min(2, track.numberOfChannels), pad = 0.05;
  if (!(duration > 0)) return null;
  return {
    duration,
    async read(from, to) {
      const base = Math.max(0, from - pad), channels = Array.from({ length: count }, () => new Float32Array(Math.ceil((to + pad - base) * rate)));
      // מתחילים מעט לפני, כי בקובץ דחוס המסגרת הראשונה תלויה בקודמות לה.
      for await (const { buffer, timestamp } of sink.buffers(first + Math.max(0, base - 0.2), first + Math.min(duration, to + pad))) {
        const at = Math.round((timestamp - first - base) * rate);
        for (let c = 0; c < count; c++) { const data = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)), skip = Math.max(0, -at), room = channels[c].length - Math.max(0, at); if (room > 0 && skip < data.length) channels[c].set(data.subarray(skip, skip + room), Math.max(0, at)); }
      }
      return toRate(channels, rate, from - base, to - from);
    },
    async peaks(perSecond, onProgress) {
      const out = new Float32Array(Math.max(1, Math.ceil(duration * perSecond))); let n = 0;
      for await (const { buffer, timestamp } of sink.buffers()) {
        const at = timestamp - first, size = buffer.sampleRate / perSecond;
        for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) {
          const data = buffer.getChannelData(c);
          for (let i = 0; i < data.length; i++) { const p = Math.floor((at * buffer.sampleRate + i) / size), v = Math.abs(data[i]); if (p >= 0 && p < out.length && v > out[p]) out[p] = Math.min(1, v); }
        }
        if (++n % 200 === 0) { onProgress?.(Math.min(1, at / duration)); await new Promise((r) => setTimeout(r)); }
      }
      return out;
    },
  };
}
export function longReader(blob: Blob): Promise<LongReader | null> {
  let reader = readers.get(blob);
  if (!reader) { reader = openReader(blob).catch((error) => { console.warn("[VoiceMaster][studio] ranged reading unavailable", error); return null; }); readers.set(blob, reader); }
  return reader;
}

const pieces = new Map<string, Promise<AudioBuffer>>();
/** חלק מספר index של המקור, 20 שניות בקצב האולפן. */
export function readPiece(id: string, reader: LongReader, index: number): Promise<AudioBuffer> {
  const key = `${id}|${index}`, known = pieces.get(key);
  if (known) { pieces.delete(key); pieces.set(key, known); return known; }
  const from = index * PIECE, piece = reader.read(from, Math.min(reader.duration, from + PIECE));
  pieces.set(key, piece); piece.catch(() => pieces.delete(key));
  if (pieces.size > CACHE) pieces.delete(pieces.keys().next().value!);
  return piece;
}
export const releasePieces = (keep: Set<string>) => { for (const key of pieces.keys()) if (!keep.has(key.split("|")[0])) pieces.delete(key); };

/** אורך הקובץ בלי לפענח את כולו. */
export async function audioDuration(blob: Blob): Promise<number> {
  const reader = blob.size > 2_000_000 ? await longReader(blob) : null;
  if (reader) return reader.duration;
  const buffer = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await blob.arrayBuffer()).catch(() => { throw new Error("הדפדפן לא הצליח לקרוא את קובץ השמע. נסו קובץ MP3 או WAV."); });
  return buffer.duration;
}
/** פסגות של קובץ, בחלקים כשהוא ארוך. */
export async function audioPeaks(blob: Blob, perSecond: number, onProgress?: (fraction: number) => void): Promise<{ duration: number; peaks: Float32Array }> {
  const reader = blob.size > 2_000_000 ? await longReader(blob) : null;
  if (reader && reader.duration > LONG_SECONDS) return { duration: reader.duration, peaks: await reader.peaks(perSecond, onProgress) };
  const buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  return { duration: buffer.duration, peaks: computePeaks([buffer.getChannelData(0)], buffer.sampleRate, perSecond) };
}
