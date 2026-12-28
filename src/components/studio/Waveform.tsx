import { memo, useEffect, useRef } from "react";
import { clipDuration, PEAK_RATE, type Clip, type Pattern, type Project } from "../../lib/studio/types";
import { isReversed } from "../../lib/studio/effects";

/** מצייר רק את החלק של הקליפ שנמצא במסך, ולכן גם שעה של אודיו נשארת קלה. */
export default memo(function Waveform({ clip, peaks, zoom, from, to, height, color }: { clip: Clip; peaks: Float32Array; zoom: number; from: number; to: number; height: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null), width = Math.max(0, Math.ceil(to - from));
  useEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !width) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1), duration = clipDuration(clip), reversed = isReversed(clip.effects), middle = height / 2;
    canvas.width = width * ratio; canvas.height = height * ratio;
    ctx.scale(ratio, ratio);
    ctx.fillStyle = color;
    const perPixel = (clip.speed * PEAK_RATE) / zoom;
    for (let x = 0; x < width; x++) {
      const time = (from + x) / zoom, local = (reversed ? duration - time : time) * clip.speed, at = (clip.offset + local) * PEAK_RATE;
      const a = Math.max(0, Math.floor(reversed ? at - perPixel : at)), b = Math.max(a + 1, Math.ceil(reversed ? at : at + perPixel));
      let peak = 0;
      for (let i = a; i < b && i < peaks.length; i++) if (peaks[i] > peak) peak = peaks[i];
      const fade = Math.min(1, clip.fadeIn > 0 ? time / clip.fadeIn : 1, clip.fadeOut > 0 ? (duration - time) / clip.fadeOut : 1);
      const size = Math.max(0.5, Math.min(1, peak * clip.gain * Math.max(0, fade)) * (middle - 2));
      ctx.fillRect(x, middle - size, 1, size * 2);
    }
  }, [clip, peaks, zoom, from, width, height, color]);
  return <canvas ref={ref} className="pointer-events-none absolute top-0" style={{ left: from, width, height }} />;
});

/** מציג את התווים של התבנית במקום צורת הגל, כך שרואים מה מנוגן. */
export const NotesPreview = memo(function NotesPreview({ clip, pattern, project, zoom, from, to, height, color }: { clip: Clip; pattern: Pattern; project: Pick<Project, "bpm" | "beats">; zoom: number; from: number; to: number; height: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null), width = Math.max(0, Math.ceil(to - from)), { bpm } = project;
  useEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !width) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1), step = 15 / bpm, rows: Array<{ step: number; length: number; row: number; velocity: number }> = [];
    canvas.width = width * ratio; canvas.height = height * ratio; ctx.scale(ratio, ratio); ctx.fillStyle = color;
    let row = 0;
    for (const channel of pattern.channels) {
      if (!channel.notes.length) continue;
      const keys = channel.notes.map((n) => n.key), low = Math.min(...keys), high = Math.max(...keys);
      channel.notes.forEach((n) => rows.push({ ...n, row: row + high - n.key }));
      row += high - low + 1;
    }
    const top = 20, size = Math.min(7, (height - top - 4) / Math.max(1, row));
    for (const n of rows) {
      const x = ((n.step * step - clip.offset) / clip.speed) * zoom - from, w = Math.max(2, ((n.length * step) / clip.speed) * zoom - 1);
      if (x + w < 0 || x > width) continue;
      ctx.globalAlpha = 0.45 + n.velocity * 0.55; ctx.fillRect(x, top + n.row * size, w, Math.max(1.2, size - 1));
    }
  }, [clip, pattern, bpm, zoom, from, width, height, color]);
  return <canvas ref={ref} className="pointer-events-none absolute top-0" style={{ left: from, width, height }} />;
});
