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
