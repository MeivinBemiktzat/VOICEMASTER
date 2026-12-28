import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AudioLines, ChevronDown, ChevronUp, Copy, MoreVertical, Mic, Music, Plus, Sparkles, Trash2, Upload } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { useStudio } from "../../lib/studio/store";
import { mapClips, mapTrack, snapTime, trimClip } from "../../lib/studio/edits";
import { clipDuration, clipEnd, projectEnd, type Clip, type StudioTrack, type TrackRole } from "../../lib/studio/types";
import { meters, onPlayhead, playbackStatus, playhead, seek } from "../../lib/studio/player";
import { useDarkMode } from "../../hooks/useDarkMode";
import { useToast } from "../../lib/ToastContext";
import { errorMessage } from "../../lib/useAiAction";
import { Menu, formatTime } from "../ui";
import Waveform from "./Waveform";

export const ROLE: Record<TrackRole, { label: string; icon: typeof Mic; dark: string; light: string }> = {
  voice: { label: "דיבור", icon: Mic, dark: "139 152 255", light: "72 82 205" },
  music: { label: "מוזיקה", icon: Music, dark: "240 184 84", light: "158 100 8" },
  effect: { label: "אפקטים", icon: Sparkles, dark: "78 205 196", light: "12 122 116" },
  audio: { label: "אודיו", icon: AudioLines, dark: "214 146 240", light: "146 62 176" },
};
export const MIN_ZOOM = 1, MAX_ZOOM = 600;
export const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
const RULER = 32, LANE = 84;
const STEPS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
const gridStep = (zoom: number, pixels: number) => STEPS.find((s) => s * zoom >= pixels) ?? 600;

type Drag = { mode: "move" | "start" | "end" | "fadeIn" | "fadeOut"; clip: Clip; ids: string[]; x: number; y: number; moved: boolean };

export default function Timeline({ onPick, onFiles }: { onPick: () => void; onFiles: (files: File[], at: { start: number; trackId?: string }) => void }) {
  const { project, sources, selection, selectedTrack, range, tool, zoom, snap } = useStudio(), { isDark } = useDarkMode(), showToast = useToast();
  const scroller = useRef<HTMLDivElement>(null), cursor = useRef<HTMLDivElement>(null), guide = useRef<HTMLDivElement>(null), anchor = useRef<{ time: number; x: number } | null>(null);
  const [view, setView] = useState({ left: 0, width: 1000 }), [head, setHead] = useState(168);
  const end = projectEnd(project), width = Math.max(view.width - head, (end + 20) * zoom);

  // חלון התצוגה, מעוגל כדי לא לרנדר בכל פיקסל של גלילה
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const left = Math.floor(el.scrollLeft / 200) * 200;
    setView((v) => (v.left === left && v.width === el.clientWidth ? v : { left, width: el.clientWidth }));
    setHead(el.clientWidth < 620 ? 104 : 168);
  }, []);
  useEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller.current!);
    return () => observer.disconnect();
  }, [measure]);

  // זום סביב העכבר: הנקודה שמתחתיו נשארת במקום
  useEffect(() => {
    const el = scroller.current!;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const current = studio.getStudio().zoom, x = Math.max(0, e.clientX - el.getBoundingClientRect().left - head);
      anchor.current = { time: (el.scrollLeft + x) / current, x };
      studio.setStudio({ zoom: clampZoom(current * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.006)) });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [head]);
  const lastZoom = useRef(zoom);
  useLayoutEffect(() => {
    const el = scroller.current!;
    if (lastZoom.current !== zoom) {
      const x = playhead() * lastZoom.current - el.scrollLeft, visible = x >= 0 && x <= el.clientWidth - head;
      const keep = anchor.current ?? (visible ? { time: playhead(), x } : { time: el.scrollLeft / lastZoom.current, x: 0 });
      el.scrollLeft = keep.time * zoom - keep.x;
      anchor.current = null; lastZoom.current = zoom;
    }
    measure();
  }, [zoom, head, measure]);

  // הסמן ומדי העוצמה מצוירים ישירות, בלי רינדור של React
  useEffect(() => {
    const data = new Float32Array(512);
    return onPlayhead((time) => {
      const el = scroller.current, x = time * studio.getStudio().zoom;
      if (cursor.current) cursor.current.style.transform = `translateX(${x}px)`;
      if (!el) return;
      const visible = el.clientWidth - head;
      if (playbackStatus() === "playing" && (x < el.scrollLeft || x > el.scrollLeft + visible - 20)) el.scrollLeft = Math.max(0, x - 40);
      const mixer = meters();
      el.querySelectorAll<HTMLElement>("[data-meter]").forEach((bar) => {
        const node = mixer?.strips.get(bar.dataset.meter!)?.meter;
        let peak = 0;
        if (node) { node.getFloatTimeDomainData(data); for (const v of data) peak = Math.max(peak, Math.abs(v)); }
        const db = peak > 0 ? 20 * Math.log10(peak) : -60, last = Number(bar.dataset.level || 0), level = Math.max((db + 48) / 48, node ? last - 0.03 : 0, 0);
        bar.dataset.level = String(level); bar.style.transform = `scaleX(${Math.min(1, level)})`;
      });
    });
  }, [head, zoom]);

  const timeAt = (clientX: number) => { const el = scroller.current!; return Math.max(0, (clientX - el.getBoundingClientRect().left - head + el.scrollLeft) / studio.getStudio().zoom); };
  const laneAt = (clientY: number) => { const el = scroller.current!; return Math.floor((clientY - el.getBoundingClientRect().top - RULER + el.scrollTop) / LANE); };
  const snapped = (time: number, exclude?: Set<string>, base = studio.getStudio().project) => {
    const s = studio.getStudio();
    return s.snap ? snapTime(base, time, { exclude, tolerance: 9 / s.zoom, grid: gridStep(s.zoom, 40), extra: [playhead()] }) : time;
  };
  const showGuide = (time: number | null) => { if (guide.current) { guide.current.style.display = time === null ? "none" : "block"; if (time !== null) guide.current.style.transform = `translateX(${time * studio.getStudio().zoom}px)`; } };

  /** עוקב אחרי מצביע אחד עד לשחרורו, גם מחוץ לאזור. */
  const track = (e: ReactPointerEvent, move: (e: PointerEvent) => void, done: (cancelled: boolean) => void) => {
    const id = e.pointerId;
    const onMove = (ev: PointerEvent) => { if (ev.pointerId === id) move(ev); };
    const finish = (cancelled: boolean) => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel); window.removeEventListener("keydown", key, true); done(cancelled); };
    const up = (ev: PointerEvent) => { if (ev.pointerId === id) finish(false); }, cancel = (ev: PointerEvent) => { if (ev.pointerId === id) finish(true); };
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); finish(true); } };
    window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel); window.addEventListener("keydown", key, true);
  };

  const dragTo = (drag: Drag, e: PointerEvent) => {
    const s = studio.getStudio(), dt = (e.clientX - drag.x) / s.zoom, { clip } = drag;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
      drag.moved = true;
      studio.beginGesture({ move: "הזזת קליפ", start: "חיתוך קצה", end: "חיתוך קצה", fadeIn: "דעיכה", fadeOut: "דעיכה" }[drag.mode]);
    }
    if (drag.mode === "fadeIn" || drag.mode === "fadeOut") {
      const length = clipDuration(clip), other = drag.mode === "fadeIn" ? clip.fadeOut : clip.fadeIn, value = Math.max(0, Math.min(length - other, clip[drag.mode] + (drag.mode === "fadeIn" ? dt : -dt)));
      return studio.gestureUpdate((p) => mapClips(p, [clip.id], (c) => ({ ...c, [drag.mode]: value })));
    }
    if (drag.mode !== "move") {
      const edge = drag.mode, wanted = (edge === "start" ? clip.start : clipEnd(clip)) + dt, time = e.altKey ? wanted : snapped(wanted, new Set([clip.id]));
      showGuide(time);
      const duration = s.sources.get(clip.sourceId)?.duration ?? clip.offset + clip.length;
      return studio.gestureUpdate((p) => mapClips(p, [clip.id], (c) => { const next = trimClip(c, edge, time, duration), size = clipDuration(next); return { ...next, fadeIn: Math.min(next.fadeIn, size), fadeOut: Math.min(next.fadeOut, Math.max(0, size - Math.min(next.fadeIn, size))) }; }));
    }
    const exclude = new Set(drag.ids), start = clip.start + dt, finish = start + clipDuration(clip);
    const a = snapped(start, exclude), b = snapped(finish, exclude), byEnd = Math.abs(b - finish) > 1e-6 && (Math.abs(a - start) < 1e-6 || Math.abs(b - finish) < Math.abs(a - start));
    const shift = dt + (e.altKey ? 0 : byEnd ? b - finish : a - start);
    showGuide(e.altKey ? null : byEnd ? b : a);
    const lanes = s.project.tracks, by = Math.max(0, Math.min(lanes.length - 1, laneAt(e.clientY))) - lanes.findIndex((t) => t.id === clip.trackId);
    studio.gestureUpdate((p) => {
      const moving = p.clips.filter((c) => exclude.has(c.id)), limited = Math.max(shift, -Math.min(...moving.map((c) => c.start)));
      const indexes = moving.map((c) => p.tracks.findIndex((t) => t.id === c.trackId)), lane = Math.max(-Math.min(...indexes), Math.min(p.tracks.length - 1 - Math.max(...indexes), by));
      return mapClips(p, exclude, (c) => ({ ...c, start: c.start + limited, trackId: p.tracks[p.tracks.findIndex((t) => t.id === c.trackId) + lane].id }));
    });
  };

  const onClip = (e: ReactPointerEvent, clip: Clip, mode: Drag["mode"]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (studio.getStudio().tool === "razor") { studio.split(snapped(timeAt(e.clientX)), [clip.id]); return; }
    const already = selection.includes(clip.id), many = e.shiftKey || e.ctrlKey || e.metaKey;
    if (many) studio.select(already ? selection.filter((id) => id !== clip.id) : [...selection, clip.id]);
    else if (!already) studio.select([clip.id]);
    studio.setStudio({ range: null });
    onPick();
    // במגע: נגיעה ראשונה בוחרת, וגרירה של קליפ לא מסומן ממשיכה לגלול את הציר.
    if (many || (e.pointerType === "touch" && !already)) return;
    const drag: Drag = { mode, clip, ids: mode === "move" && already ? selection : [clip.id], x: e.clientX, y: e.clientY, moved: false };
    track(e, (ev) => dragTo(drag, ev), (cancelled) => {
      showGuide(null);
      if (drag.moved) { if (cancelled) studio.cancelGesture(); else studio.endGesture(); }
      else if (already && selection.length > 1) studio.select([clip.id]);
    });
  };

  const onLane = (e: ReactPointerEvent, trackId: string) => {
    if (e.button !== 0) return;
    const from = snapped(timeAt(e.clientX)), x = e.clientX;
    let moved = false;
    studio.setStudio({ selection: [], selectedTrack: trackId, range: null });
    track(e, (ev) => {
      if (e.pointerType === "touch" || (!moved && Math.abs(ev.clientX - x) < 4)) return;
      moved = true;
      const to = snapped(timeAt(ev.clientX)), first = Math.min(laneAt(e.clientY), laneAt(ev.clientY)), last = Math.max(laneAt(e.clientY), laneAt(ev.clientY));
      if (Math.abs(to - from) > 0.01) studio.setStudio({ range: { start: Math.min(from, to), end: Math.max(from, to), trackId: first === last ? trackId : null } });
    }, (cancelled) => { if (!moved && !cancelled) seek(timeAt(x)); });
  };
  const onRuler = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    seek(snapped(timeAt(e.clientX)));
    track(e, (ev) => seek(timeAt(ev.clientX)), () => undefined);
  };

  const step = gridStep(zoom, 76), visibleEnd = view.left + view.width + 200;
  const ticks = useMemo(() => { const out: number[] = []; for (let i = Math.floor(view.left / zoom / step); i * step * zoom < visibleEnd; i++) out.push(i * step); return out; }, [view.left, visibleEnd, zoom, step]);
  const attempt = (action: () => void) => { try { action(); } catch (error) { showToast(errorMessage(error)); } };

  return (
    <div ref={scroller} dir="ltr" onScroll={measure} className="scroll-thin relative min-h-0 flex-1 overflow-auto bg-bg" style={{ overscrollBehaviorX: "contain" }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); showGuide(timeAt(e.clientX)); } }} onDragLeave={() => showGuide(null)}
      onDrop={(e) => { e.preventDefault(); showGuide(null); const files = Array.from(e.dataTransfer.files); if (files.length) onFiles(files, { start: timeAt(e.clientX), trackId: project.tracks[laneAt(e.clientY)]?.id }); }}>
      <div className="relative" style={{ width: width + head, minHeight: "100%" }}>
        <div className="sticky top-0 z-30 flex border-b border-line bg-surface" style={{ height: RULER }}>
          <div className="sticky left-0 z-10 shrink-0 border-r border-line bg-surface" style={{ width: head }}>
            <Menu button={(p) => <button {...p} dir="rtl" className="flex h-[31px] w-full items-center justify-center gap-1.5 text-xs font-bold text-mute hover:bg-soft hover:text-ink"><Plus size={14} />ערוץ</button>}>
              <div dir="rtl">{(Object.keys(ROLE) as TrackRole[]).map((r) => { const { icon: Icon, label } = ROLE[r]; return <button key={r} className="menu-item" onClick={() => studio.addTrack(r)}><Icon size={16} />ערוץ {label}</button>; })}</div>
            </Menu>
          </div>
          <div className="relative flex-1 cursor-pointer overflow-hidden" style={{ touchAction: "none" }} onPointerDown={onRuler} data-testid="ruler">
            {project.loop && <div className="absolute inset-y-0 bg-brand/25" style={{ left: project.loop.start * zoom, width: (project.loop.end - project.loop.start) * zoom }} />}
            {ticks.map((t) => <span key={t} className="absolute bottom-0 top-3 select-none border-l border-line pl-1 text-[11px] leading-4 tabular-nums text-mute" style={{ left: t * zoom }}>{step < 1 ? `${formatTime(t)}.${String(Math.round((t % 1) * 100)).padStart(2, "0")}` : formatTime(t)}</span>)}
          </div>
        </div>

        {project.tracks.map((t, index) => (
          <div key={t.id} className="flex border-b border-line" style={{ height: LANE }}>
            <TrackHeader track={t} width={head} selected={selectedTrack === t.id} isDark={isDark} first={index === 0} last={index === project.tracks.length - 1} onPick={onPick} attempt={attempt} />
            <div className={`relative flex-1 ${selectedTrack === t.id ? "bg-soft/60" : ""}`} style={{ cursor: tool === "razor" ? "crosshair" : "text", backgroundImage: "linear-gradient(to right, rgb(var(--line) / 0.55) 1px, transparent 1px)", backgroundSize: `${step * zoom}px 100%` }} onPointerDown={(e) => onLane(e, t.id)} data-testid="lane">
              {project.clips.filter((c) => c.trackId === t.id).map((c) => {
                const left = c.start * zoom, w = clipDuration(c) * zoom, from = Math.max(0, view.left - 200 - left), to = Math.min(w, visibleEnd - left);
                if (to < 0 || from > w) return null;
                const source = sources.get(c.sourceId), chosen = selection.includes(c.id), tone = isDark ? ROLE[t.role].dark : ROLE[t.role].light, silent = c.muted || t.mute;
                return (
                  <div key={c.id} data-clip={c.id} title={c.name} onPointerDown={(e) => onClip(e, c, "move")}
                    className={`group absolute bottom-1 top-1 overflow-hidden rounded-md border ${silent ? "opacity-40" : ""}`}
                    style={{ left, width: Math.max(3, w), background: `rgb(${tone} / ${chosen ? 0.36 : 0.18})`, borderColor: chosen ? "rgb(var(--ink))" : `rgb(${tone} / 0.6)`, cursor: tool === "razor" ? "crosshair" : "grab", touchAction: chosen ? "none" : "auto" }}>
                    {source && <Waveform clip={c} peaks={source.peaks} zoom={zoom} from={from} to={to} height={LANE - 10} color={`rgb(${tone})`} />}
                    {w > 46 && <span dir="auto" className="pointer-events-none absolute top-0 max-w-[calc(100%-8px)] truncate rounded-br-md px-1.5 text-[11px] font-bold leading-[18px] text-ink" style={{ left: Math.min(Math.max(0, view.left - left), Math.max(0, w - 90)), background: "rgb(var(--surface) / 0.85)" }}>{c.name}{c.effects.length > 0 && " ·fx"}</span>}
                    {tool === "select" && w > 24 && <>
                      {(["start", "end"] as const).map((edge) => <span key={edge} onPointerDown={(e) => onClip(e, c, edge)} data-edge={edge} className={`absolute inset-y-0 w-2 cursor-ew-resize ${edge === "start" ? "left-0" : "right-0"} ${chosen ? "bg-ink/25" : "group-hover:bg-ink/15"}`} />)}
                      {w > 60 && (["fadeIn", "fadeOut"] as const).map((f) => <span key={f} onPointerDown={(e) => onClip(e, c, f)} data-fade={f} title={f === "fadeIn" ? "גרירה: עלייה הדרגתית" : "גרירה: דעיכה"}
                        className={`absolute bottom-1 size-3 cursor-ew-resize rounded-full border-2 border-surface bg-ink ${chosen ? "" : "opacity-0 group-hover:opacity-100"}`} style={f === "fadeIn" ? { left: Math.max(10, c.fadeIn * zoom - 6) } : { right: Math.max(10, c.fadeOut * zoom - 6) }} />)}
                    </>}
                  </div>
                );
              })}
              {range && (range.trackId === null || range.trackId === t.id) && <div className="pointer-events-none absolute inset-y-0 border-x border-brand bg-brand/20" style={{ left: range.start * zoom, width: (range.end - range.start) * zoom }} />}
            </div>
          </div>
        ))}
        {/* הסמן מתחת לכותרות הערוצים ומעל הקליפים */}
        <div className="pointer-events-none absolute inset-y-0 z-10" style={{ left: head }}>
          <div ref={guide} className="absolute inset-y-0 hidden w-px bg-sun" />
          <div ref={cursor} className="absolute inset-y-0 w-px bg-danger" data-testid="playhead" />
        </div>
        {!project.clips.length && (
          <div dir="rtl" className="sticky left-0 flex flex-col items-center gap-3 px-6 py-10 text-center" style={{ width: view.width }}>
            <p className="font-bold text-ink">הציר ריק</p>
            <p className="max-w-sm text-sm leading-6 text-mute">הוסיפו הקלטה מהספרייה, גררו לכאן קובץ שמע או הקליטו במיקרופון.</p>
            <label className="btn btn-primary cursor-pointer"><Upload size={16} />העלאת קובץ<input type="file" accept="audio/*" multiple className="sr-only" onChange={(e) => { onFiles(Array.from(e.target.files ?? []), { start: 0 }); e.target.value = ""; }} /></label>
          </div>
        )}
      </div>
    </div>
  );
}

function TrackHeader({ track, width, selected, isDark, first, last, onPick, attempt }: { track: StudioTrack; width: number; selected: boolean; isDark: boolean; first: boolean; last: boolean; onPick: () => void; attempt: (action: () => void) => void }) {
  const [editing, setEditing] = useState<string | null>(null), { icon: Icon } = ROLE[track.role], tone = isDark ? ROLE[track.role].dark : ROLE[track.role].light;
  const pick = () => { studio.setStudio({ selectedTrack: track.id, selection: [], range: null }); onPick(); };
  const rename = () => { if (editing?.trim() && editing !== track.name) studio.updateTrack(track.id, { name: editing.trim() }, "שם ערוץ"); setEditing(null); };
  const toggle = (key: "mute" | "solo", letter: string, title: string, on: string) => (
    <button aria-pressed={track[key]} title={title} aria-label={`${title}: ${track.name}`} onClick={() => studio.updateTrack(track.id, { [key]: !track[key] }, title)} className={`size-6 shrink-0 rounded text-xs font-bold ${track[key] ? on : "bg-soft text-mute hover:text-ink"}`}>{letter}</button>
  );
  return (
    <div dir="rtl" className={`sticky left-0 z-20 flex shrink-0 flex-col has-[[aria-expanded=true]]:z-40 justify-center gap-1.5 border-r border-line px-2 ${selected ? "bg-soft" : "bg-surface"}`} style={{ width }} onClick={(e) => { if (e.target === e.currentTarget) pick(); }}>
      <div className="flex items-center gap-1">
        <Icon size={15} className="shrink-0" style={{ color: `rgb(${tone})` }} />
        {editing === null ? <button onClick={pick} onDoubleClick={() => setEditing(track.name)} className="min-w-0 flex-1 truncate text-start text-xs font-bold text-ink" title={`${track.name} (לחיצה כפולה לשינוי שם)`}>{track.name}</button>
          : <input autoFocus value={editing} onChange={(e) => setEditing(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === "Enter") rename(); if (e.key === "Escape") setEditing(null); }} className="min-w-0 flex-1 rounded border border-brand bg-surface px-1 text-xs text-ink" aria-label="שם הערוץ" />}
        <Menu align="end" button={(p) => <button {...p} className="flex size-6 items-center justify-center rounded text-mute hover:bg-line hover:text-ink" aria-label={`פעולות: ${track.name}`}><MoreVertical size={14} /></button>}>
          <button className="menu-item" onClick={() => setEditing(track.name)}>שינוי שם</button>
          <button className="menu-item" disabled={first} onClick={() => studio.moveTrack(track.id, -1)}><ChevronUp size={16} />הזזה למעלה</button>
          <button className="menu-item" disabled={last} onClick={() => studio.moveTrack(track.id, 1)}><ChevronDown size={16} />הזזה למטה</button>
          <button className="menu-item" onClick={() => studio.select(studio.getStudio().project.clips.filter((c) => c.trackId === track.id).map((c) => c.id))}><Copy size={16} />בחירת כל הקליפים</button>
          <button className="menu-item !text-danger" onClick={() => attempt(() => studio.removeTrack(track.id))}><Trash2 size={16} />מחיקת ערוץ</button>
        </Menu>
      </div>
      <div className="flex items-center gap-1">
        {toggle("mute", "M", "השתקה", "bg-danger text-bg")}{toggle("solo", "S", "סולו", "bg-sun text-sunink")}
        {width > 120 && <input dir="ltr" type="range" min={0} max={1.5} step={0.01} value={track.volume} aria-label={`עוצמה: ${track.name}`} title={`${Math.round(track.volume * 100)}%`} className="h-4 min-w-0 flex-1"
          onPointerDown={() => window.addEventListener("pointerup", studio.endGesture, { once: true })} onKeyUp={studio.endGesture} onDoubleClick={() => studio.updateTrack(track.id, { volume: 1 }, "עוצמת ערוץ")}
          onChange={(e) => { const volume = +e.target.value; studio.beginGesture("עוצמת ערוץ"); studio.gestureUpdate((p) => mapTrack(p, track.id, { volume })); }} />}
      </div>
      <div dir="ltr" className="h-1 overflow-hidden rounded-full bg-line"><div data-meter={track.id} className="h-full origin-left bg-ok" style={{ transform: "scaleX(0)" }} /></div>
    </div>
  );
}
