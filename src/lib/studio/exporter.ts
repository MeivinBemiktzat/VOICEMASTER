import { encodeWavChannels } from "../audio/wav";
import { channelsOf } from "./engine";

export type ExportFormat = "wav" | "mp3" | "phone";
export const EXPORT_FORMATS: Array<{ value: ExportFormat; label: string; hint: string; extension: string }> = [
  { value: "wav", label: "WAV", hint: "איכות מלאה, סטריאו 44.1kHz", extension: "wav" },
  { value: "mp3", label: "MP3", hint: "קובץ קטן לשיתוף, 192kbps", extension: "mp3" },
  { value: "phone", label: "WAV לטלפוניה", hint: "מונו 8kHz, מתאים למערכות טלפוניות", extension: "wav" },
];

const toInt16 = (data: Float32Array) => { const out = new Int16Array(data.length); for (let i = 0; i < data.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(data[i] * 32767))); return out; };

async function encodeMp3(buffer: AudioBuffer, onProgress?: (value: number) => void): Promise<Blob> {
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const source = channelsOf(buffer), left = toInt16(source[0]), right = toInt16(source[1] ?? source[0]);
  const encoder = new Mp3Encoder(2, buffer.sampleRate, 192), parts: BlobPart[] = [], block = 1152;
  for (let i = 0, n = 0; i < left.length; i += block, n++) {
    const chunk = encoder.encodeBuffer(left.subarray(i, i + block), right.subarray(i, i + block));
    if (chunk.length) parts.push(new Uint8Array(chunk));
    if (n % 400 === 0) { onProgress?.(i / left.length); await new Promise((resolve) => setTimeout(resolve)); }
  }
  const last = encoder.flush();
  if (last.length) parts.push(new Uint8Array(last));
  return new Blob(parts, { type: "audio/mpeg" });
}

async function forPhone(buffer: AudioBuffer): Promise<Blob> {
  const ctx = new OfflineAudioContext(1, Math.ceil(buffer.duration * 8000), 8000), source = ctx.createBufferSource();
  source.buffer = buffer; source.connect(ctx.destination); source.start();
  const result = await ctx.startRendering();
  return encodeWavChannels([result.getChannelData(0)], 8000);
}

/** מקודד שמקבל את האודיו בחלקים. */
export async function makeEncoder(format: ExportFormat, rate: number): Promise<{ add: (channels: Float32Array[]) => Promise<void>; finish: () => Promise<Blob> }> {
  const parts: BlobPart[] = [], breathe = () => new Promise<void>((resolve) => setTimeout(resolve));
  if (format === "mp3") {
    const { Mp3Encoder } = await import("@breezystack/lamejs"), encoder = new Mp3Encoder(2, rate, 192), block = 1152;
    let rest: [Int16Array, Int16Array] = [new Int16Array(0), new Int16Array(0)];
    const push = (data: ArrayLike<number>) => { if (data.length) parts.push(new Uint8Array(data)); }, join = (a: Int16Array, b: Int16Array) => { const out = new Int16Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
    return {
      async add(channels) {
        const left = join(rest[0], toInt16(channels[0])), right = join(rest[1], toInt16(channels[1] ?? channels[0])); let i = 0;
        for (let n = 0; i + block <= left.length; i += block, n++) { push(encoder.encodeBuffer(left.subarray(i, i + block), right.subarray(i, i + block))); if (n % 400 === 0) await breathe(); }
        rest = [left.slice(i), right.slice(i)];
      },
      async finish() { if (rest[0].length) push(encoder.encodeBuffer(rest[0], rest[1])); push(encoder.flush()); return new Blob(parts, { type: "audio/mpeg" }); },
    };
  }
  const phone = format === "phone", count = phone ? 1 : 2, outRate = phone ? 8000 : rate, step = 441, hold = step * 10;
  let frames = 0, pending = new Float32Array(0), history = new Float32Array(hold);
  const write = (channels: Float32Array[]) => { const data = channels.map(toInt16), out = new Int16Array(data[0].length * count); for (let i = 0; i < data[0].length; i++) for (let c = 0; c < count; c++) out[i * count + c] = (data[c] ?? data[0])[i]; parts.push(out); frames += data[0].length; };
  // המרה ל-8kHz נעשית עם מעט אודיו מלפני ומאחרי, כדי שלא יישמע מעבר בין החלקים.
  const convert = async (last: boolean) => {
    const usable = last ? pending.length : Math.floor((pending.length - hold) / step) * step;
    if (usable <= 0) return;
    const input = new Float32Array(history.length + Math.min(pending.length, usable + hold)); input.set(history); input.set(pending.subarray(0, usable + hold), history.length);
    const ctx = new OfflineAudioContext(1, Math.ceil((input.length / rate) * 8000), 8000), buffer = new AudioBuffer({ numberOfChannels: 1, length: input.length, sampleRate: rate }), source = ctx.createBufferSource();
    buffer.copyToChannel(input, 0); source.buffer = buffer; source.connect(ctx.destination); source.start();
    const from = Math.round((history.length / rate) * 8000);
    write([(await ctx.startRendering()).getChannelData(0).subarray(from, from + Math.round((usable / rate) * 8000))]);
    history = input.slice(usable, usable + hold); pending = pending.slice(usable);
  };
  return {
    async add(channels) {
      if (!phone) { write(channels); return breathe(); }
      const mono = new Float32Array(pending.length + channels[0].length); mono.set(pending);
      for (let i = 0; i < channels[0].length; i++) { let sum = 0; for (const c of channels) sum += c[i]; mono[pending.length + i] = sum / channels.length; }
      pending = mono; await convert(false);
    },
    async finish() {
      if (phone) await convert(true);
      const header = new Uint8Array(await encodeWavChannels(Array.from({ length: count }, () => new Float32Array(0)), outRate).arrayBuffer()), view = new DataView(header.buffer), size = frames * count * 2;
      view.setUint32(4, 36 + size, true); view.setUint32(40, size, true);
      return new Blob([header, ...parts], { type: "audio/wav" });
    },
  };
}

export function encodeBuffer(buffer: AudioBuffer, format: ExportFormat, onProgress?: (value: number) => void): Promise<Blob> {
  if (format === "mp3") return encodeMp3(buffer, onProgress);
  if (format === "phone") return forPhone(buffer);
  return Promise.resolve(encodeWavChannels(channelsOf(buffer), buffer.sampleRate));
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = filename.replace(/[\\/:*?"<>|]+/g, " ").trim();
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
