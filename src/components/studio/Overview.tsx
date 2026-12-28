import { useEffect, useRef } from "react";
import { useStudio } from "../../lib/studio/store";
import { clipDuration, projectEnd } from "../../lib/studio/types";
import { onPlayhead } from "../../lib/studio/player";
import { useDarkMode } from "../../hooks/useDarkMode";
import { trackColor } from "./Timeline";

/** מבט-על על כל הפרויקט. גרירה עליו מזיזה את הציר. */
export default function Overview() {
  const { project, zoom } = useStudio(), { isDark } = useDarkMode(), canvas = useRef<HTMLCanvasElement>(null), frame = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), end = Math.max(10, projectEnd(project) * 1.03);
  const scroller = () => document.querySelector<HTMLElement>('[data-guide="studio.timeline"]');
  useEffect(() => {
    const draw = () => {
      const el = canvas.current, ctx = el?.getContext("2d");
      if (!el || !ctx) return;
      const w = (el.width = el.clientWidth * 2), h = (el.height = el.clientHeight * 2), row = (h - 4) / Math.max(1, project.tracks.length);
      for (const c of project.clips) { const i = project.tracks.findIndex((t) => t.id === c.trackId); ctx.fillStyle = trackColor(project.tracks[i], isDark, c.muted ? 0.3 : 0.85); ctx.fillRect((c.start / end) * w, 2 + i * row, Math.max(2, (clipDuration(c) / end) * w), Math.max(2, row - 2)); }
    };
    draw();
    const observer = new ResizeObserver(draw); observer.observe(canvas.current!);
    return () => observer.disconnect();
  }, [project, isDark, end]);
  useEffect(() => {
    const place = (time?: number) => {
      const el = scroller(), width = canvas.current?.clientWidth ?? 0;
      if (time !== undefined && head.current) head.current.style.transform = `translateX(${Math.min(1, time / end) * width}px)`;
      if (el && frame.current) { const left = el.scrollLeft / zoom / end, w = (el.clientWidth - 168) / zoom / end; frame.current.style.left = `${Math.min(100, left * 100)}%`; frame.current.style.width = `${Math.min(100 - Math.min(100, left * 100), w * 100)}%`; }
    };
    const el = scroller(), onScroll = () => place();
    el?.addEventListener("scroll", onScroll); window.addEventListener("resize", onScroll);
    const off = onPlayhead(place);
    return () => { off(); el?.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); };
  }, [zoom, end]);
  const go = (e: { clientX: number }) => { const el = scroller(), r = canvas.current!.getBoundingClientRect(); if (el) el.scrollLeft = ((e.clientX - r.left) / r.width) * end * zoom - (el.clientWidth - 168) / 2; };
  return (
    <div dir="ltr" className="relative h-9 shrink-0 cursor-pointer border-b border-line bg-surface/80" style={{ touchAction: "none" }} aria-label="מבט על כל הפרויקט" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); go(e); }} onPointerMove={(e) => { if (e.buttons) go(e); }}>
      <canvas ref={canvas} className="size-full" />
      <div ref={frame} className="pointer-events-none absolute inset-y-0 rounded border-2 border-ink/50 bg-ink/5" />
      <div ref={head} className="pointer-events-none absolute inset-y-0 left-0 w-px bg-danger" />
    </div>
  );
}
