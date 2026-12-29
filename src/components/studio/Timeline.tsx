import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AudioLines, ChevronDown, ChevronUp, Copy, MoreVertical, Mic, Music, Piano, Plus, SlidersHorizontal, Sparkles, Trash2, Upload, X } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { useStudio } from "../../lib/studio/store";
import { mapClips, mapTrack, removeClips, snapTime, trimClip } from "../../lib/studio/edits";
import { gridStep, snapStep } from "../../lib/studio/grid";
import { DRAG_TYPE, MEDIA_FILES, placeItem } from "../../lib/studio/browser";
import { barSeconds, clipDuration, clipEnd, patternIdOf, projectEnd, usableDuration, type AutomationPoint, type Clip, type StudioTrack, type TrackRole } from "../../lib/studio/types";
import { useAppStore } from "../../lib/AppStore";
import { meters, onPlayhead, playbackStatus, playhead, seek } from "../../lib/studio/player";
import { useDarkMode } from "../../hooks/useDarkMode";
import { useToast } from "../../lib/ToastContext";
import { errorMessage } from "../../lib/useAiAction";
import { Menu, formatTime } from "../ui";
import Waveform, { NotesPreview } from "./Waveform";
import ClipMenu from "./ClipMenu";

export const ROLE: Record<TrackRole, { label: string; icon: typeof Mic; dark: string; light: string }> = {
  voice: { label: "דיבור", icon: Mic, dark: "139 152 255", light: "72 82 205" },
  music: { label: "מוזיקה", icon: Music, dark: "240 184 84", light: "158 100 8" },
  effect: { label: "אפקטים", icon: Sparkles, dark: "78 205 196", light: "12 122 116" },
  audio: { label: "אודיו", icon: AudioLines, dark: "214 146 240", light: "146 62 176" },
};
export const MIN_ZOOM = 1, MAX_ZOOM = 600;
export const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
const RULER = 44;
/** צבע הערוץ: גוון שהמשתמש בחר, או הצבע של סוג הערוץ. */
export const trackColor = (track: Pick<StudioTrack, "role" | "hue">, isDark: boolean, alpha = 1) =>
  track.hue === undefined ? `rgb(${isDark ? ROLE[track.role].dark : ROLE[track.role].light} / ${alpha})` : `hsl(${track.hue} ${isDark ? "75% 72%" : "62% 36%"} / ${alpha})`;
export const TRACK_HUES = [220, 265, 310, 345, 15, 42, 90, 150, 178, 200];

type Drag = { mode: "move" | "start" | "end" | "fadeIn" | "fadeOut" | "slip"; clip: Clip; ids: string[]; x: number; y: number; moved: boolean };

export default function Timeline({ onPick, onFiles }: { onPick: () => void; onFiles: (files: File[], at: { start?: number; trackId?: string; ownTracks?: boolean }) => void }) {
  const { project, sources, selection, selectedTrack, range, tool, zoom, view: look } = useStudio(), { isDark } = useDarkMode(), showToast = useToast(), { tracks: library } = useAppStore(), LANE = look.lane;
  const [menu, setMenu] = useState<{ x: number; y: number; clip: Clip; time: number } | null>(null);
  const picker = useRef<HTMLInputElement>(null), scroller = useRef<HTMLDivElement>(null), cursor = useRef<HTMLDivElement>(null), guide = useRef<HTMLDivElement>(null), anchor = useRef<{ time: number; x: number } | null>(null);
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
    return s.snap ? snapTime(base, time, { exclude, tolerance: 9 / s.zoom, grid: snapStep(s.project, s.view, s.zoom), extra: [playhead(), ...s.project.markers.map((m) => m.time)] }) : time;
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
      studio.beginGesture({ move: "הזזת קליפ", start: "חיתוך קצה", end: "חיתוך קצה", fadeIn: "דעיכה", fadeOut: "דעיכה", slip: "הסטת תוכן" }[drag.mode]);
    }
    const total = (() => { const source = s.sources.get(clip.sourceId); return source ? usableDuration(source) : clip.offset + clip.length; })();
    if (drag.mode === "slip") {
      const offset = Math.max(0, Math.min(total - clip.length, clip.offset - dt * clip.speed));
      return studio.gestureUpdate((p) => mapClips(p, [clip.id], (c) => ({ ...c, offset })));
    }
    if (drag.mode === "fadeIn" || drag.mode === "fadeOut") {
      const length = clipDuration(clip), other = drag.mode === "fadeIn" ? clip.fadeOut : clip.fadeIn, value = Math.max(0, Math.min(length - other, clip[drag.mode] + (drag.mode === "fadeIn" ? dt : -dt)));
      return studio.gestureUpdate((p) => mapClips(p, [clip.id], (c) => ({ ...c, [drag.mode]: value })));
    }
    if (drag.mode !== "move") {
      const edge = drag.mode, wanted = (edge === "start" ? clip.start : clipEnd(clip)) + dt, time = e.altKey ? wanted : snapped(wanted, new Set([clip.id]));
      showGuide(time);
      return studio.gestureUpdate((p) => mapClips(p, [clip.id], (c) => { const next = trimClip(c, edge, time, total), size = clipDuration(next); return { ...next, fadeIn: Math.min(next.fadeIn, size), fadeOut: Math.min(next.fadeOut, Math.max(0, size - Math.min(next.fadeIn, size))) }; }));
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
    const { tool: active } = studio.getStudio();
    if (active === "razor") { studio.split(snapped(timeAt(e.clientX)), [clip.id]); return; }
    if (active === "erase" || active === "mute") return sweep(e, active, clip);
    if (active === "slip") mode = "slip";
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

  /** מחק והשתקה: גרירה על פני כמה קליפים פועלת על כולם, ונרשמת כצעד ביטול אחד. */
  const sweep = (e: ReactPointerEvent, active: "erase" | "mute", first: Clip | null) => {
    const hit = new Set<string>(first ? [first.id] : []), muted = first ? !first.muted : true;
    studio.beginGesture(active === "erase" ? "מחיקה" : "השתקת קליפים");
    const update = () => studio.gestureUpdate((p) => (active === "erase" ? removeClips(p, hit) : mapClips(p, hit, (c) => ({ ...c, muted }))));
    if (hit.size) update();
    track(e, (ev) => { const id = (document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-clip]") as HTMLElement | null)?.dataset.clip; if (id && !hit.has(id)) { hit.add(id); update(); } }, (cancelled) => { if (cancelled) studio.cancelGesture(); else studio.endGesture(); });
  };
  const draw = (e: ReactPointerEvent, trackId: string) => {
    const pattern = studio.activePattern() ?? studio.addPattern(), s = studio.getStudio(), bar = barSeconds(s.project);
    const at = s.snap ? Math.floor(timeAt(e.clientX) / bar + 0.001) * bar : timeAt(e.clientX);
    attempt(() => studio.placePattern(pattern.id, { start: at, trackId }));
  };

  const onLane = (e: ReactPointerEvent, trackId: string) => {
    if (e.button !== 0) return;
    const { tool: active } = studio.getStudio();
    if (active === "draw") return draw(e, trackId);
    if (active === "erase" || active === "mute") return sweep(e, active, null);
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

  const step = gridStep(project, look.ruler, zoom, 76), fine = gridStep(project, look.ruler, zoom, 14), bar = barSeconds(project), visibleEnd = view.left + view.width + 200;
  const tickLabel = (t: number) => { if (look.ruler === "bars") { const n = Math.round(t / (bar / project.beats) * 100) / 100, beat = n % project.beats; return beat ? `${Math.floor(n / project.beats) + 1}.${beat + 1}` : String(Math.round(n / project.beats) + 1); } return step < 1 ? `${formatTime(t)}.${String(Math.round((t % 1) * 100)).padStart(2, "0")}` : formatTime(t); };
  const ticks = useMemo(() => { const out: number[] = []; for (let i = Math.floor(view.left / zoom / step); i * step * zoom < visibleEnd; i++) out.push(i * step); return out; }, [view.left, visibleEnd, zoom, step]);
  const attempt = (action: () => void) => { try { action(); } catch (error) { showToast(errorMessage(error)); } };

  return (
    <div ref={scroller} dir="ltr" onScroll={measure} data-guide="studio.timeline" className="scroll-thin relative min-h-0 flex-1 overflow-auto bg-bg/60" style={{ overscrollBehaviorX: "contain" }}
      onDragOver={(e) => { if (["Files", DRAG_TYPE].some((t) => e.dataTransfer.types.includes(t))) { e.preventDefault(); showGuide(timeAt(e.clientX)); } }} onDragLeave={() => showGuide(null)}
      onDrop={(e) => { e.preventDefault(); showGuide(null); const at = { start: snapped(timeAt(e.clientX)), trackId: project.tracks[laneAt(e.clientY)]?.id }, item = e.dataTransfer.getData(DRAG_TYPE); if (item) { void placeItem(JSON.parse(item), library, at).catch((error) => showToast(errorMessage(error))); return; } const files = Array.from(e.dataTransfer.files); if (files.length) onFiles(files, { start: timeAt(e.clientX), trackId: project.tracks[laneAt(e.clientY)]?.id }); }}>
      <div className="relative" style={{ width: width + head, minHeight: "100%" }}>
        <div className="sticky top-0 z-30 flex border-b border-line bg-surface" style={{ height: RULER }}>
          <div className="sticky left-0 z-10 shrink-0 border-r border-line bg-surface" style={{ width: head }}>
            <Menu button={(p) => <button {...p} dir="rtl" className="flex h-[43px] w-full items-center justify-center gap-1.5 text-xs font-bold text-mute hover:bg-soft hover:text-ink"><Plus size={14} />ערוץ</button>}>
              <div dir="rtl">{(Object.keys(ROLE) as TrackRole[]).map((r) => { const { icon: Icon, label } = ROLE[r]; return <button key={r} className="menu-item" onClick={() => studio.addTrack(r)}><Icon size={16} />ערוץ {label}</button>; })}
                <div className="my-1 border-t border-line" />
                <button className="menu-item" data-testid="track-upload" onClick={() => picker.current?.click()}><Upload size={16} />העלאת קבצים מהמחשב</button></div>
            </Menu>
            <input ref={picker} type="file" accept={MEDIA_FILES} multiple hidden data-testid="track-files" aria-label="העלאת קבצים מהמחשב לערוצים חדשים" onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) onFiles(files, { start: playhead(), ownTracks: true }); }} />
          </div>
          <div className="relative flex-1 cursor-pointer overflow-hidden" style={{ touchAction: "none" }} onPointerDown={onRuler} data-testid="ruler">
            {project.loop && <div className="absolute inset-y-0 bg-brand/25" style={{ left: project.loop.start * zoom, width: (project.loop.end - project.loop.start) * zoom }} />}
            {ticks.map((t) => <span key={t} className="absolute bottom-0 top-6 select-none border-l border-line pl-1 text-[11px] leading-4 tabular-nums text-mute" style={{ left: t * zoom }}>{tickLabel(t)}</span>)}
            {project.markers.map((m) => <button key={m.id} dir="rtl" data-marker={m.id} onPointerDown={(e) => { e.stopPropagation(); seek(m.time); }} onDoubleClick={() => { const name = window.prompt("שם הסמן. למחיקה: השאירו ריק", m.name); if (name === "") studio.removeMarker(m.id); else if (name) studio.commit("שם סמן", (p) => ({ ...p, markers: p.markers.map((x) => (x.id === m.id ? { ...x, name } : x)) })); }} title={`${m.name} (לחיצה כפולה לשינוי או מחיקה)`} className="absolute top-0.5 z-10 max-w-32 truncate rounded-e-sm bg-sun px-1.5 text-[11px] font-bold leading-4 text-sunink" style={{ left: m.time * zoom }}>{m.name}</button>)}
          </div>
        </div>

        {project.tracks.map((t, index) => (
          <div key={t.id} className="flex border-b border-line" style={{ height: LANE }}>
            <TrackHeader track={t} width={head} selected={selectedTrack === t.id} isDark={isDark} first={index === 0} last={index === project.tracks.length - 1} onPick={onPick} attempt={attempt} />
            <div className={`relative flex-1 ${selectedTrack === t.id ? "bg-soft/60" : ""}`} style={{ cursor: { select: "text", razor: "crosshair", draw: "copy", erase: "not-allowed", mute: "pointer", slip: "ew-resize" }[tool], backgroundImage: "linear-gradient(to right, rgb(var(--line) / 0.9) 1px, transparent 1px), linear-gradient(to right, rgb(var(--line) / 0.35) 1px, transparent 1px)", backgroundSize: `${step * zoom}px 100%, ${fine * zoom}px 100%` }} onPointerDown={(e) => onLane(e, t.id)} data-testid="lane">
              {project.clips.filter((c) => c.trackId === t.id).map((c) => {
                const left = c.start * zoom, w = clipDuration(c) * zoom, from = Math.max(0, view.left - 200 - left), to = Math.min(w, visibleEnd - left);
                if (to < 0 || from > w) return null;
                const source = sources.get(c.sourceId), chosen = selection.includes(c.id), color = (a?: number) => trackColor(t, isDark, a), silent = c.muted || t.mute, pattern = patternIdOf(c) ? project.patterns.find((p) => p.id === patternIdOf(c)) : undefined;
                return (
                  <div key={c.id} data-clip={c.id} title={c.name} onPointerDown={(e) => onClip(e, c, "move")}
                    onContextMenu={(e) => { e.preventDefault(); if (!selection.includes(c.id)) studio.select([c.id]); setMenu({ x: e.clientX, y: e.clientY, clip: c, time: timeAt(e.clientX) }); }}
                    onDoubleClick={() => { if (tool === "select" && pattern) { studio.setStudio({ activePattern: pattern.id, activeChannel: pattern.channels[0]?.id ?? null }); studio.setView({ dock: "rack" }); } }}
                    className={`group absolute bottom-1 top-1 overflow-hidden rounded-md border ${silent ? "opacity-40" : ""}`}
                    style={{ left, width: Math.max(3, w), background: `linear-gradient(${color(chosen ? 0.42 : 0.22)}, ${color(chosen ? 0.42 : 0.22)}), rgb(var(--surface) / 0.75)`, borderColor: chosen ? "rgb(var(--ink))" : color(0.7), cursor: tool === "select" ? "grab" : "inherit", touchAction: chosen ? "none" : "auto" }}>
                    {pattern ? <NotesPreview clip={c} pattern={pattern} project={project} zoom={zoom} from={from} to={to} height={LANE - 10} color={color()} /> : source && <Waveform clip={c} peaks={source.peaks} zoom={zoom} from={from} to={to} height={LANE - 10} color={color()} />}
                    {w > 46 && <span dir="auto" className="pointer-events-none absolute top-0 max-w-[calc(100%-8px)] truncate rounded-br-md px-1.5 text-[11px] font-bold leading-[18px] text-ink" style={{ left: Math.min(Math.max(0, view.left - left), Math.max(0, w - 90)), background: "rgb(var(--surface) / 0.85)" }}>{c.name}{c.effects.length > 0 && " ·fx"}</span>}
                    {tool === "select" && w > 24 && <>
                      {(["start", "end"] as const).map((edge) => <span key={edge} onPointerDown={(e) => onClip(e, c, edge)} data-edge={edge} className={`absolute inset-y-0 w-2 cursor-ew-resize ${edge === "start" ? "left-0" : "right-0"} ${chosen ? "bg-ink/25" : "group-hover:bg-ink/15"}`} />)}
                      {w > 60 && (["fadeIn", "fadeOut"] as const).map((f) => <span key={f} onPointerDown={(e) => onClip(e, c, f)} data-fade={f} title={f === "fadeIn" ? "גרירה: עלייה הדרגתית" : "גרירה: דעיכה"}
                        className={`absolute bottom-1 size-3 cursor-ew-resize rounded-full border-2 border-surface bg-ink ${chosen ? "" : "opacity-0 group-hover:opacity-100"}`} style={f === "fadeIn" ? { left: Math.max(10, c.fadeIn * zoom - 6) } : { right: Math.max(10, c.fadeOut * zoom - 6) }} />)}
                    </>}
                  </div>
                );
              })}
              {look.automation && <Automation track={t} zoom={zoom} height={LANE} width={width} color={trackColor(t, isDark)} />}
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
            <p className="text-lg font-bold text-ink">הציר ריק</p>
            <p className="max-w-sm text-sm leading-6 text-mute">גררו לכאן הקלטה, מקצב או אפקט מהדפדפן, העלו קובץ, או הקליטו במיקרופון.</p>
            <label className="btn btn-primary cursor-pointer"><Upload size={16} />העלאת קובץ<input type="file" accept={MEDIA_FILES} multiple className="sr-only" onChange={(e) => { onFiles(Array.from(e.target.files ?? []), { start: 0 }); e.target.value = ""; }} /></label>
          </div>
        )}
      </div>
      {menu && <ClipMenu {...menu} onClose={() => setMenu(null)} onEdit={onPick} />}
    </div>
  );
}

/** עקומת עוצמה: לחיצה מוסיפה נקודה, גרירה מזיזה, לחיצה כפולה או לחצן ימני מוחקים. */
function Automation({ track, zoom, height, width, color }: { track: StudioTrack; zoom: number; height: number; width: number; color: string }) {
  const box = useRef<HTMLDivElement>(null), top = 6, span = height - 12, max = 1.5;
  const y = (v: number) => top + (1 - v / max) * span, points = track.automation;
  const at = (e: { clientX: number; clientY: number }): AutomationPoint => { const r = box.current!.getBoundingClientRect(); return { time: Math.max(0, (e.clientX - r.left) / zoom), value: Math.min(max, Math.max(0, (1 - (e.clientY - r.top - top) / span) * max)) }; };
  const set = (next: AutomationPoint[]) => studio.gestureUpdate((p) => mapTrack(p, track.id, { automation: next.sort((a, b) => a.time - b.time) }));
  const down = (e: ReactPointerEvent, index: number | null) => {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const rest = points.filter((_, i) => i !== index), x = e.clientX, py = e.clientY;
    let moved = index === null;
    studio.beginGesture("אוטומציית עוצמה");
    if (moved) set([...rest, at(e)]);
    const move = (ev: PointerEvent) => { if (!moved && Math.hypot(ev.clientX - x, ev.clientY - py) < 3) return; moved = true; const p = at(ev); set([...rest, { ...p, value: Math.abs(p.value - 1) < 0.04 ? 1 : p.value }]); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); studio.endGesture(); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  };
  const remove = (index: number) => studio.updateTrack(track.id, { automation: points.filter((_, i) => i !== index) }, "מחיקת נקודה");
  const line = points.length ? [`0,${y(points[0].value)}`, ...points.map((p) => `${p.time * zoom},${y(p.value)}`), `${width},${y(points[points.length - 1].value)}`].join(" ") : `0,${y(1)} ${width},${y(1)}`;
  return (
    <div ref={box} data-automation={track.id} className="absolute inset-0 z-[5] cursor-crosshair bg-bg/35" style={{ touchAction: "none" }} onPointerDown={(e) => down(e, null)}>
      <svg className="absolute inset-0 size-full" aria-hidden="true"><polyline points={line} fill="none" stroke={color} strokeWidth="2" strokeDasharray={points.length ? undefined : "5 5"} /></svg>
      {points.map((p, i) => <span key={i} title={`${Math.round(p.value * 100)}%`} onPointerDown={(e) => down(e, i)} onDoubleClick={(e) => { e.stopPropagation(); remove(i); }} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); remove(i); }} className="absolute size-3 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-surface" style={{ left: p.time * zoom, top: y(p.value), background: color }} />)}
    </div>
  );
}

function TrackHeader({ track, width, selected, isDark, first, last, onPick, attempt }: { track: StudioTrack; width: number; selected: boolean; isDark: boolean; first: boolean; last: boolean; onPick: () => void; attempt: (action: () => void) => void }) {
  const [editing, setEditing] = useState<string | null>(null), { icon: Icon } = ROLE[track.role], color = trackColor(track, isDark);
  const pick = () => { studio.setStudio({ selectedTrack: track.id, selection: [], range: null }); onPick(); };
  const rename = () => { if (editing?.trim() && editing !== track.name) studio.updateTrack(track.id, { name: editing.trim() }, "שם ערוץ"); setEditing(null); };
  const toggle = (key: "mute" | "solo", letter: string, title: string, on: string) => (
    <button aria-pressed={track[key]} title={title} aria-label={`${title}: ${track.name}`} onClick={() => studio.updateTrack(track.id, { [key]: !track[key] }, title)} className={`size-6 shrink-0 rounded text-xs font-bold ${track[key] ? on : "bg-soft text-mute hover:text-ink"}`}>{letter}</button>
  );
  return (
    <div dir="rtl" data-track={track.id} className={`sticky left-0 z-20 flex shrink-0 flex-col has-[[aria-expanded=true]]:z-40 justify-center gap-1.5 border-r border-line px-2 ${selected ? "bg-soft" : "bg-surface"}`} style={{ width, boxShadow: `inset -4px 0 ${color}` }} onClick={(e) => { if (e.target === e.currentTarget) pick(); }}>
      <div className="flex items-center gap-1">
        <Icon size={15} className="shrink-0" style={{ color }} />
        {editing === null ? <button onClick={pick} onDoubleClick={() => setEditing(track.name)} className="min-w-0 flex-1 truncate text-start text-xs font-bold text-ink" title={`${track.name} (לחיצה כפולה לשינוי שם)`}>{track.name}</button>
          : <input autoFocus value={editing} onChange={(e) => setEditing(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === "Enter") rename(); if (e.key === "Escape") setEditing(null); }} className="min-w-0 flex-1 rounded border border-brand bg-surface px-1 text-xs text-ink" aria-label="שם הערוץ" />}
        <Menu align="end" button={(p) => <button {...p} className="flex size-6 items-center justify-center rounded text-mute hover:bg-line hover:text-ink" aria-label={`פעולות: ${track.name}`}><MoreVertical size={14} /></button>}>
          <button className="menu-item" onClick={() => setEditing(track.name)}>שינוי שם</button>
          <button className="menu-item" disabled={first} onClick={() => studio.moveTrack(track.id, -1)}><ChevronUp size={16} />הזזה למעלה</button>
          <button className="menu-item" disabled={last} onClick={() => studio.moveTrack(track.id, 1)}><ChevronDown size={16} />הזזה למטה</button>
          <button className="menu-item" onClick={() => studio.select(studio.getStudio().project.clips.filter((c) => c.trackId === track.id).map((c) => c.id))}><Copy size={16} />בחירת כל הקליפים</button>
          <div className="flex flex-wrap gap-1.5 px-3 py-2" role="group" aria-label="צבע הערוץ">{TRACK_HUES.map((h) => <button key={h} data-close className={`size-5 rounded-full border-2 ${track.hue === h ? "border-ink" : "border-transparent"}`} style={{ background: `hsl(${h} 65% 55%)` }} aria-label={`גוון ${h}`} onClick={() => studio.updateTrack(track.id, { hue: h }, "צבע ערוץ")} />)}<button data-close className="flex size-5 items-center justify-center rounded-full border border-line text-mute" aria-label="צבע ברירת מחדל" onClick={() => studio.updateTrack(track.id, { hue: undefined }, "צבע ערוץ")}><X size={12} /></button></div>
          <button className="menu-item" onClick={() => { pick(); studio.setView({ dock: "mixer" }); }}><SlidersHorizontal size={16} />הצגה במיקסר</button>
          {track.automation.length > 0 && <button className="menu-item" onClick={() => studio.updateTrack(track.id, { automation: [] }, "איפוס אוטומציה")}><Piano size={16} className="opacity-0" />איפוס אוטומציה</button>}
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
