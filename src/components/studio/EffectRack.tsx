import { ChevronDown, ChevronUp, X } from "lucide-react";
import { allEffects, effectLabel, isLiveEffect } from "../../lib/studio/effects";
import * as studio from "../../lib/studio/store";
import type { ClipEffectRef } from "../../lib/studio/types";
import Slider from "./Slider";

/** שרשרת אפקטים מסודרת לערוץ או למאסטר. */
export default function EffectRack({ list, onChange }: { list: ClipEffectRef[]; onChange: (label: string, next: ClipEffectRef[], live?: boolean) => void }) {
  const effects = allEffects().filter((e) => isLiveEffect(e.value)), groups = [...new Set(effects.map((e) => e.group))];
  const move = (i: number, by: number) => { const next = [...list]; next.splice(i + by, 0, ...next.splice(i, 1)); onChange("סדר אפקטים", next); };
  return (
    <div className="space-y-2" data-guide="studio.track-effects">
      {list.map((ref, i) => (
        <div key={ref.type} className="flex items-end gap-1 rounded-lg bg-soft p-2">
          <div className="min-w-0 flex-1"><Slider label={`${i + 1}. ${effectLabel(ref.type)}`} value={ref.amount} min={0} max={1} step={0.05} reset={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(amount) => onChange("עוצמת אפקט", list.map((e) => (e.type === ref.type ? { ...e, amount } : e)), true)} /></div>
          <span className="flex flex-col"><button className="text-mute hover:text-ink disabled:opacity-30" disabled={!i} onClick={() => move(i, -1)} aria-label="הקדמה בשרשרת"><ChevronUp size={14} /></button><button className="text-mute hover:text-ink disabled:opacity-30" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="דחייה בשרשרת"><ChevronDown size={14} /></button></span>
          <button className="btn-icon !size-7" aria-label={`הסרת ${effectLabel(ref.type)}`} onClick={() => onChange("הסרת אפקט", list.filter((e) => e.type !== ref.type))}><X size={14} /></button>
        </div>
      ))}
      <select className="field" value="" aria-label="הוספת אפקט לערוץ" onChange={(e) => onChange(`אפקט ${effectLabel(e.target.value)}`, [...list, { type: e.target.value, amount: 1 }])}>
        <option value="" disabled>הוספת אפקט</option>
        {groups.map((g) => <optgroup key={g} label={g}>{effects.filter((e) => e.group === g && !list.some((r) => r.type === e.value)).map((e) => <option key={e.value} value={e.value}>{e.label}</option>)}</optgroup>)}
      </select>
    </div>
  );
}
export const setTrackEffects = (id: string) => (label: string, effects: ClipEffectRef[], live?: boolean) => live
  ? studio.gestureUpdate((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, effects } : t)) })) : studio.updateTrack(id, { effects }, label);
export const setMasterEffects = (label: string, effects: ClipEffectRef[], live?: boolean) => { const change = (p: ReturnType<typeof studio.getStudio>["project"]) => ({ ...p, master: { ...p.master, effects } }); if (live) studio.gestureUpdate(change); else studio.commit(label, change); };
