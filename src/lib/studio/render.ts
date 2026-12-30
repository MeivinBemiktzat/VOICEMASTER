/** עיבוד הפרויקט לקובץ. פרויקט ארוך מעובד ומקודד בחלקים של דקה, כך שהזיכרון אינו תלוי באורך. */
import { channelsOf, renderProject, renderWindow, renderSpan, RATE, type RenderOptions } from "./engine";
import { encodeBuffer, makeEncoder, type ExportFormat } from "./exporter";
import type { Project, Source } from "./types";

const WHOLE_SECONDS = 480, WINDOW = 60, BLEND = 441;
export async function renderFile(project: Project, sources: Map<string, Source>, options: RenderOptions & { format: ExportFormat; onProgress?: (message: string, fraction: number) => void; signal?: AbortSignal }): Promise<{ blob: Blob; duration: number }> {
  const { start, seconds } = renderSpan(project, options), { format, onProgress } = options;
  if (seconds <= WHOLE_SECONDS) {
    const buffer = await renderProject(project, sources, options);
    return { blob: await encodeBuffer(buffer, format, (v) => onProgress?.(`מקודד ${Math.round(v * 100)}%`, v)), duration: buffer.duration };
  }
  if (format === "wav" && seconds * RATE * 4 > 4_200_000_000) throw new Error("קובץ WAV מוגבל ל-4GB, שהם כשש וחצי שעות. ייצאו ל-MP3 או בחרו טווח קצר יותר.");
  const encoder = await makeEncoder(format, RATE);
  let carry: Float32Array[] | null = null;
  for (let at = 0; at < seconds; at += WINDOW) {
    options.signal?.throwIfAborted();
    onProgress?.(`מעבד ${Math.round((at / seconds) * 100)}%`, at / seconds);
    const length = Math.min(WINDOW, seconds - at), last = at + length >= seconds - 1e-6;
    const buffer = await renderWindow(project, sources, options, start + at, length + (last ? 0 : BLEND / RATE)), frames = Math.round(length * RATE), channels = channelsOf(buffer);
    const out = channels.map((c) => c.slice(0, last ? c.length : frames));
    // מעבר קצר בין החלקים, כדי שהבדל זעיר במצב המגביל לא יישמע.
    if (carry) out.forEach((c, i) => { for (let n = 0; n < BLEND && n < c.length; n++) c[n] = carry![i][n] * (1 - n / BLEND) + c[n] * (n / BLEND); });
    carry = last ? null : channels.map((c) => c.slice(frames, frames + BLEND));
    await encoder.add(out);
  }
  return { blob: await encoder.finish(), duration: seconds };
}
