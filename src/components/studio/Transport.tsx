import { useEffect, useRef, useState } from "react";
import { Circle, Eraser, FlagTriangleRight, Loader2, Magnet, Maximize2, Minus, MousePointer2, MoveHorizontal, Pause, Pencil, Play, Plus, Repeat, Scissors, SkipBack, SplitSquareHorizontal, Square, Timer, Trash2, VolumeX, ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { useStudio, type SnapMode, type Tool } from "../../lib/studio/store";
import * as player from "../../lib/studio/player";
import { barsAt, SNAP_LABELS } from "../../lib/studio/grid";
import { MAX_BPM, MIN_BPM, setTempo } from "../../lib/studio/patterns";
import { clampZoom } from "./Timeline";
import { useToast } from "../../lib/ToastContext";
import { formatTime } from "../ui";

export const TOOLS: Array<{ id: Tool; label: string; key: string; icon: LucideIcon }> = [
  { id: "select", label: "בחירה והזזה", key: "V", icon: MousePointer2 }, { id: "razor", label: "חיתוך", key: "C", icon: Scissors }, { id: "draw", label: "ציור תבנית", key: "P", icon: Pencil },
  { id: "erase", label: "מחק", key: "E", icon: Eraser }, { id: "mute", label: "השתקת קליפים", key: "T", icon: VolumeX }, { id: "slip", label: "הסטת תוכן בתוך קליפ", key: "Y", icon: MoveHorizontal },
];
const Divider = () => <span className="mx-1 h-7 w-px shrink-0 bg-line" />;

function Scope() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const data = new Float32Array(1024); let level = 0;
    return player.onPlayhead(() => {
      const el = canvas.current, ctx = el?.getContext("2d");
      if (!el || !ctx || !el.clientWidth) return;
      const w = el.clientWidth * 2, h = el.clientHeight * 2, css = getComputedStyle(el), node = player.meters()?.meter;
      if (el.width !== w) { el.width = w; el.height = h; }
      let peak = 0;
      if (node) { node.getFloatTimeDomainData(data); for (const v of data) peak = Math.max(peak, Math.abs(v)); }
      level = Math.max(peak > 0 ? Math.min(1, (20 * Math.log10(peak) + 54) / 54) : 0, level - 0.02);
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = `rgb(${css.getPropertyValue("--brand")})`; ctx.lineWidth = 2.5; ctx.beginPath();
      for (let x = 0; x <= w; x += 4) { const v = node ? data[Math.floor((x / w) * 1023)] : 0; ctx.lineTo(x, (h - 10) / 2 - v * (h / 2 - 8)); }
      ctx.stroke();
      ctx.fillStyle = `rgb(${css.getPropertyValue("--line")})`; ctx.fillRect(0, h - 7, w, 7);
      ctx.fillStyle = `rgb(${css.getPropertyValue(level > 0.97 ? "--danger" : "--ok")})`; ctx.fillRect(0, h - 7, w * level, 7);
    });
  }, []);
  return <canvas ref={canvas} dir="ltr" className="h-10 w-28 shrink-0 rounded-md bg-bg/80" title="צורת הגל והעוצמה ביציאה" aria-hidden="true" />;
}

function Tempo() {
  const { project } = useStudio(), [draft, setDraft] = useState<string | null>(null), taps = useRef<number[]>([]);
  const set = (bpm: number, label = "קצב") => studio.commit(label, (p) => setTempo(p, bpm));
  const finish = () => { const value = Number(draft); if (draft !== null && Number.isFinite(value) && value > 0) set(value); setDraft(null); };
  const tap = () => { const now = performance.now(), list = taps.current; if (list.length && now - list[list.length - 1] > 2000) list.length = 0; list.push(now); if (list.length > 8) list.shift(); if (list.length > 2) set(60000 / ((now - list[0]) / (list.length - 1))); };
  return (
    <div className="flex shrink-0 items-center gap-0.5 rounded-md bg-bg/80 px-1" data-guide="studio.tempo">
      <button className="btn-icon !size-7" disabled={project.bpm <= MIN_BPM} onClick={() => set(project.bpm - 1)} aria-label="קצב איטי יותר"><Minus size={13} /></button>
      <label className="text-center"><input value={draft ?? project.bpm} inputMode="decimal" onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} onBlur={finish} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className="block w-12 bg-transparent text-center text-base font-bold leading-5 tabular-nums text-ink focus:outline-none" aria-label="קצב בפעימות לדקה" /><span className="block text-[10px] leading-3 text-mute">BPM</span></label>
      <button className="btn-icon !size-7" disabled={project.bpm >= MAX_BPM} onClick={() => set(project.bpm + 1)} aria-label="קצב מהיר יותר"><Plus size={13} /></button>
      <button dir="rtl" className="h-8 rounded px-2 text-[11px] font-bold text-mute hover:bg-soft hover:text-ink" onClick={tap} title="הקישו כמה פעמים לפי הקצב">הקשה</button>
      <select dir="rtl" value={project.beats} onChange={(e) => studio.commit("משקל", (p) => setTempo(p, p.bpm, +e.target.value))} className="h-8 rounded bg-transparent text-xs font-bold text-ink" aria-label="פעימות בתיבה">{[2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n} className="bg-surface">{n}/4</option>)}</select>
    </div>
  );
}

export default function Transport({ recording, onToggle, onRecord, onLoop, onFit }: { recording: boolean; onToggle: () => void; onRecord: () => void; onLoop: () => void; onFit: () => void }) {
  const { project, tool, snap, zoom, selection, range, view } = useStudio(), status = player.usePlayback(), showToast = useToast(), clock = useRef<HTMLSpanElement>(null), bars = useRef<HTMLSpanElement>(null);
  const playing = status !== "stopped", hasClips = project.clips.length > 0;
  useEffect(() => player.onPlayhead((time) => { if (clock.current) clock.current.textContent = formatTime(time, true); if (bars.current) bars.current.textContent = barsAt(time, studio.getStudio().project); }), [project.bpm, project.beats]);
  return (
    <div dir="ltr" className="scroll-thin flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-surface/95 px-2 py-1.5" data-guide="studio.transport">
      <button className="btn-icon" onClick={() => player.seek(0)} title="להתחלה (Home)" aria-label="להתחלה"><SkipBack size={18} /></button>
      <button className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-brand text-onbrand hover:bg-brand/90 disabled:opacity-40" disabled={!hasClips && !recording} onClick={onToggle} title="נגינה ועצירה (רווח)" aria-label={playing ? "עצירה" : "נגינה"} data-guide="studio.play">{status === "loading" ? <Loader2 size={20} className="animate-spin" /> : playing ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}</button>
      <button className={`btn-icon ${recording ? "!bg-danger !text-bg" : "!text-danger"}`} onClick={onRecord} title="הקלטה מהמיקרופון (R)" aria-label={recording ? "סיום הקלטה" : "הקלטה"} data-guide="studio.record">{recording ? <Square size={16} /> : <Circle size={17} fill="currentColor" />}</button>
      <button className="btn-icon" aria-pressed={!!project.loop} onClick={onLoop} title="לולאה על הטווח או הבחירה (L)" aria-label="לולאה" data-guide="studio.loop"><Repeat size={17} /></button>
      <div className="mx-1 shrink-0 rounded-md bg-bg/80 px-2.5 py-1 text-center"><span ref={clock} className="block w-[82px] text-lg font-bold leading-5 tabular-nums text-ink" data-testid="clock">00:00.00</span><span ref={bars} className="block text-[11px] leading-3 tabular-nums text-mute" title="תיבה, פעימה, שש-עשרית">1.1.1</span></div>
      <Tempo />
      <button className="btn-icon" aria-pressed={view.metronome} onClick={() => studio.setView({ metronome: !view.metronome })} title="מטרונום (K)" aria-label="מטרונום" data-guide="studio.metronome"><Timer size={17} /></button>
      <button dir="rtl" className="btn-icon !w-auto px-2 text-[11px] font-bold" aria-pressed={view.countIn} onClick={() => studio.setView({ countIn: !view.countIn })} title="ספירת תיבה אחת לפני הקלטה">ספירה</button>
      <Scope />
      <Divider />
      <div className="flex shrink-0" role="group" aria-label="כלי עריכה" data-guide="studio.tools">{TOOLS.map(({ id, label, key, icon: Icon }) => <button key={id} className="btn-icon" aria-pressed={tool === id} onClick={() => studio.setStudio({ tool: id })} title={`${label} (${key})`} aria-label={`כלי: ${label}`}><Icon size={17} /></button>)}</div>
      <Divider />
      <button className="btn-icon" disabled={!hasClips} onClick={() => { if (!studio.split(player.playhead())) showToast("הסמן אינו נמצא על קליפ"); }} title="פיצול בסמן (S)" aria-label="פיצול בסמן" data-guide="studio.split"><SplitSquareHorizontal size={17} /></button>
      <button className="btn-icon" onClick={() => studio.addMarker(player.playhead())} title="סמן במקום הנוכחי (N)" aria-label="הוספת סמן"><FlagTriangleRight size={17} /></button>
      <button className="btn-icon" disabled={!selection.length && !range} onClick={(e) => studio.removeSelected(e.shiftKey)} title="מחיקה (Delete). עם Shift: גם צמצום הרווח" aria-label="מחיקה"><Trash2 size={17} /></button>
      <Divider />
      <button className="btn-icon" aria-pressed={snap} onClick={() => studio.setStudio({ snap: !snap })} title="הצמדה לרשת ולקצוות" aria-label="הצמדה"><Magnet size={17} /></button>
      <select dir="rtl" className="h-9 shrink-0 rounded-lg bg-bg/80 px-1.5 text-xs font-bold text-ink disabled:opacity-40" disabled={!snap} value={view.snapTo} onChange={(e) => studio.setView({ snapTo: e.target.value as SnapMode })} aria-label="דיוק ההצמדה">{(Object.keys(SNAP_LABELS) as SnapMode[]).map((m) => <option key={m} value={m} className="bg-surface">{SNAP_LABELS[m]}</option>)}</select>
      <button className="btn-icon" onClick={() => studio.setStudio({ zoom: clampZoom(zoom / 1.4) })} title="התרחקות (-)" aria-label="התרחקות"><ZoomOut size={17} /></button>
      <button className="btn-icon" onClick={() => studio.setStudio({ zoom: clampZoom(zoom * 1.4) })} title="התקרבות (+)" aria-label="התקרבות"><ZoomIn size={17} /></button>
      <button className="btn-icon" disabled={!hasClips} onClick={onFit} title="הצגת כל הפרויקט (F)" aria-label="הצגת כל הפרויקט"><Maximize2 size={16} /></button>
    </div>
  );
}
