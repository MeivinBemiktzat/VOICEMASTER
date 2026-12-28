import { Copy, Minus, Pause, Play, Plus, SquareArrowUp, Trash2 } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { useStudio } from "../../lib/studio/store";
import { BEATS, beatPattern, mapPattern, MAX_BARS } from "../../lib/studio/patterns";
import { newId } from "../../lib/studio/edits";
import { togglePattern, usePlayingPattern } from "../../lib/studio/patternPlayer";
import { useToast } from "../../lib/ToastContext";
import { errorMessage } from "../../lib/useAiAction";
import type { Pattern } from "../../lib/studio/types";
import Knob from "./Knob";
import FixedMenu from "./FixedMenu";

/** שורת השליטה בתבנית הפעילה, משותפת למקצבים ולתווים. */
export default function PatternBar({ children }: { children?: React.ReactNode }) {
  const { project } = useStudio(), playing = usePlayingPattern(), showToast = useToast(), pattern = studio.activePattern();
  const open = (p: Pattern) => studio.setStudio({ activePattern: p.id, activeChannel: p.channels[0]?.id ?? null });
  const add = <FixedMenu button={(p) => <button {...p} className="btn-icon !size-8" title="תבנית חדשה" aria-label="תבנית חדשה"><Plus size={16} /></button>}>
    <button className="menu-item" onClick={() => studio.addPattern()}>תבנית ריקה</button>
    <p className="px-3 pb-1 pt-2 text-xs font-bold text-mute">מקצב מוכן</p>
    {BEATS.map((b) => <button key={b.id} className="menu-item !py-1.5" onClick={() => studio.addPattern(beatPattern(b.id))}>{b.label}</button>)}
  </FixedMenu>;
  if (!pattern) return <div className="flex h-11 items-center gap-2 px-3">{add}<span className="text-sm text-mute">אין תבניות בפרויקט</span></div>;
  const change = (label: string, fn: (p: Pattern) => Pattern) => studio.commit(label, (p) => mapPattern(p, pattern.id, fn));
  const setBars = (bars: number) => change("אורך תבנית", (p) => ({ ...p, bars: Math.min(MAX_BARS, Math.max(1, bars)) }));
  const used = project.clips.some((c) => c.sourceId === `pattern:${pattern.id}`);
  return (
    <div className="scroll-thin flex min-h-11 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line px-2">
      <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-onbrand" onClick={() => void togglePattern(pattern.id).catch((e) => showToast(errorMessage(e)))} aria-label={playing === pattern.id ? "עצירת התבנית" : "ניגון התבנית בלולאה"} title="ניגון התבנית בלולאה">{playing === pattern.id ? <Pause size={15} /> : <Play size={15} />}</button>
      <select className="field !w-40 shrink-0 !py-1.5 font-bold" value={pattern.id} aria-label="התבנית הפעילה" onChange={(e) => open(studio.patternById(e.target.value)!)}>{project.patterns.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <button className="btn btn-quiet !min-h-8 shrink-0 !px-2.5 text-xs" onClick={() => { const name = window.prompt("שם התבנית", pattern.name)?.trim(); if (name) studio.commit("שם תבנית", (p) => ({ ...mapPattern(p, pattern.id, (x) => ({ ...x, name })), clips: p.clips.map((c) => (c.sourceId === `pattern:${pattern.id}` ? { ...c, name } : c)) })); }}>שינוי שם</button>
      {add}
      <button className="btn-icon !size-8" title="שכפול התבנית" aria-label="שכפול התבנית" onClick={() => studio.addPattern({ ...pattern, id: newId(), name: `${pattern.name} (עותק)`, channels: pattern.channels.map((c) => ({ ...c, id: newId() })) })}><Copy size={15} /></button>
      <button className="btn-icon !size-8" title="מחיקת התבנית" aria-label="מחיקת התבנית" onClick={() => { if (!used || window.confirm(`התבנית "${pattern.name}" נמצאת על הציר. למחוק אותה ואת הקליפים שלה?`)) studio.removePattern(pattern.id); }}><Trash2 size={15} /></button>
      <span className="mx-1 h-6 w-px shrink-0 bg-line" />
      <div className="flex shrink-0 items-center gap-0.5 text-xs text-ink"><button className="btn-icon !size-7" disabled={pattern.bars <= 1} onClick={() => setBars(pattern.bars - 1)} aria-label="פחות תיבות"><Minus size={13} /></button><span className="min-w-14 text-center font-bold tabular-nums">{pattern.bars === 1 ? "תיבה אחת" : `${pattern.bars} תיבות`}</span><button className="btn-icon !size-7" disabled={pattern.bars >= MAX_BARS} onClick={() => setBars(pattern.bars + 1)} aria-label="עוד תיבות"><Plus size={13} /></button>
        <button className="btn btn-quiet !min-h-7 !px-2 text-xs" disabled={pattern.bars * 2 > MAX_BARS} title="מכפיל את האורך ומעתיק את התווים" onClick={() => { const by = pattern.bars * project.beats * 4; change("הכפלת תבנית", (p) => ({ ...p, bars: p.bars * 2, channels: p.channels.map((c) => ({ ...c, notes: [...c.notes.filter((n) => n.step < by), ...c.notes.filter((n) => n.step < by).map((n) => ({ ...n, step: n.step + by }))] })) })); }}>×2</button></div>
      <div className="flex shrink-0 items-center text-xs text-mute">נדנוד<Knob hideLabel size={28} label="נדנוד (סווינג)" value={pattern.swing} min={0} max={1} step={0.05} reset={0} format={(v) => `${Math.round(v * 100)}%`} onChange={(swing) => studio.gestureUpdate((p) => mapPattern(p, pattern.id, (x) => ({ ...x, swing })))} /></div>
      {children}
      <span className="flex-1" />
      <button className="btn btn-primary !min-h-8 shrink-0 !px-3 text-xs" data-guide="studio.pattern-place" onClick={() => { try { studio.placePattern(pattern.id); showToast("התבנית נוספה לציר", "success"); } catch (e) { showToast(errorMessage(e)); } }}><SquareArrowUp size={14} />הוספה לציר</button>
    </div>
  );
}
