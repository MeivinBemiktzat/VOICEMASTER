import { useEffect, useRef } from "react";
import { Plus, SlidersHorizontal } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { useStudio } from "../../lib/studio/store";
import { mapTrack } from "../../lib/studio/edits";
import { onPlayhead, meters } from "../../lib/studio/player";
import { effectLabel } from "../../lib/studio/effects";
import type { StudioTrack } from "../../lib/studio/types";
import { useDarkMode } from "../../hooks/useDarkMode";
import Knob from "./Knob";
import { ROLE, trackColor } from "./Timeline";

const db = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 10) / 10}`, faderDb = (v: number) => (v < 0.001 ? "−∞" : `${v > 1.001 ? "+" : ""}${(20 * Math.log10(v)).toFixed(1)}`);

function Fader({ label, value, onChange, meter }: { label: string; value: number; onChange: (v: number) => void; meter: string }) {
  return (
    <div className="flex min-h-24 flex-1 items-stretch justify-center gap-2" dir="ltr">
      <input type="range" min={0} max={1.5} step={0.01} value={value} aria-label={label} title={`${faderDb(value)} dB`} className="fader" onPointerDown={() => window.addEventListener("pointerup", studio.endGesture, { once: true })} onKeyUp={studio.endGesture} onBlur={studio.endGesture}
        onDoubleClick={() => { studio.beginGesture(label); onChange(1); studio.endGesture(); }} onChange={(e) => { studio.beginGesture(label); onChange(+e.target.value); }} />
      <div className="relative w-2.5 overflow-hidden rounded-sm bg-line" aria-hidden="true"><div data-vmeter={meter} className="absolute inset-0 origin-bottom" style={{ background: "linear-gradient(to top, rgb(var(--ok)) 60%, #f5b848 82%, rgb(var(--danger)) 97%)", transform: "scaleY(0)" }} /></div>
    </div>
  );
}

export default function Mixer() {
  const { project, selectedTrack } = useStudio(), { isDark } = useDarkMode(), root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const data = new Float32Array(512);
    return onPlayhead(() => {
      const mixer = meters();
      root.current?.querySelectorAll<HTMLElement>("[data-vmeter]").forEach((bar) => {
        const id = bar.dataset.vmeter!, node = id === "master" ? mixer?.meter : mixer?.strips.get(id)?.meter;
        let peak = 0;
        if (node) { node.getFloatTimeDomainData(data); for (const v of data) peak = Math.max(peak, Math.abs(v)); }
        const level = Math.max(0, peak > 0 ? (20 * Math.log10(peak) + 54) / 54 : 0, node ? Number(bar.dataset.level || 0) - 0.025 : 0);
        bar.dataset.level = String(level); bar.style.transform = `scaleY(${Math.min(1, level)})`;
      });
    });
  }, []);
  const pick = (id: string) => { studio.setStudio({ selectedTrack: id, selection: [], range: null }); };
  const strip = (t: StudioTrack) => {
    const { icon: Icon } = ROLE[t.role], set = (patch: Partial<StudioTrack>) => studio.gestureUpdate((p) => mapTrack(p, t.id, patch));
    return (
      <div key={t.id} data-strip={t.id} onPointerDown={() => { if (selectedTrack !== t.id) pick(t.id); }} className={`flex w-[116px] shrink-0 flex-col gap-1.5 border-e border-line p-2 ${selectedTrack === t.id ? "bg-soft" : ""}`} style={{ boxShadow: `inset 0 3px ${trackColor(t, isDark)}` }}>
        <div className="flex items-center gap-1 pt-1 text-xs font-bold text-ink"><Icon size={13} className="shrink-0" style={{ color: trackColor(t, isDark) }} /><span className="truncate" title={t.name}>{t.name}</span></div>
        <button className="flex items-center gap-1 rounded bg-bg/70 px-1.5 py-1 text-[11px] text-mute hover:text-ink" title={t.effects.map((e) => effectLabel(e.type)).join(" ← ") || "הוספת אפקטים לערוץ"} onClick={() => { pick(t.id); studio.setView({ inspector: true }); }}>{t.effects.length ? <SlidersHorizontal size={11} /> : <Plus size={11} />}<span className="truncate">{t.effects.length === 1 ? effectLabel(t.effects[0].type) : t.effects.length ? `${t.effects.length} אפקטים` : "אפקטים"}</span></button>
        <div className="flex justify-between">{(["low", "mid", "high"] as const).map((band, i) => <Knob key={band} hideLabel size={27} label={["נמוכים", "אמצע", "גבוהים"][i]} value={t[band]} min={-15} max={15} step={0.5} reset={0} format={db} onChange={(v) => set({ [band]: v })} />)}</div>
        <div className="flex justify-between"><Knob hideLabel size={27} label="איזון שמאל / ימין" value={t.pan} min={-1} max={1} step={0.05} reset={0} format={(v) => (v ? `${v < 0 ? "שמאל" : "ימין"} ${Math.round(Math.abs(v) * 100)}` : "מרכז")} onChange={(pan) => set({ pan })} /><Knob hideLabel size={27} label="הדהוד" value={t.reverb} min={0} max={1} step={0.02} reset={0} format={(v) => `${Math.round(v * 100)}%`} onChange={(reverb) => set({ reverb })} /><Knob hideLabel size={27} label="דחיסה" value={t.compress} min={0} max={1} step={0.02} reset={0} format={(v) => `${Math.round(v * 100)}%`} onChange={(compress) => set({ compress })} /></div>
        <Fader label={`עוצמה: ${t.name}`} value={t.volume} meter={t.id} onChange={(volume) => set({ volume })} />
        <div dir="ltr" className="text-center text-[11px] font-bold tabular-nums text-ink">{faderDb(t.volume)}</div>
        <div className="grid grid-cols-2 gap-1"><button aria-pressed={t.mute} aria-label={`השתקה במיקסר: ${t.name}`} onClick={() => studio.updateTrack(t.id, { mute: !t.mute }, "השתקה")} className={`rounded py-1 text-[11px] font-bold ${t.mute ? "bg-danger text-bg" : "bg-bg/70 text-mute hover:text-ink"}`}>השתק</button><button aria-pressed={t.solo} aria-label={`סולו במיקסר: ${t.name}`} onClick={() => studio.updateTrack(t.id, { solo: !t.solo }, "סולו")} className={`rounded py-1 text-[11px] font-bold ${t.solo ? "bg-sun text-sunink" : "bg-bg/70 text-mute hover:text-ink"}`}>סולו</button></div>
      </div>
    );
  };
  const { master } = project;
  return (
    <div ref={root} className="scroll-thin flex h-full overflow-x-auto" data-guide="studio.mixer">
      <div className="sticky start-0 z-10 flex w-[116px] shrink-0 flex-col gap-1.5 border-e-2 border-line bg-surface p-2" style={{ boxShadow: "inset 0 3px rgb(var(--brand))" }}>
        <div className="pt-1 text-xs font-bold text-ink">מאסטר</div>
        <button className="flex items-center gap-1 rounded bg-soft px-1.5 py-1 text-[11px] text-mute hover:text-ink" onClick={() => { studio.setStudio({ selectedTrack: null, selection: [] }); studio.setView({ inspector: true }); }}><SlidersHorizontal size={11} />{master.effects.length ? `${master.effects.length} אפקטים` : "אפקטים"}</button>
        <Fader label="עוצמת המאסטר" value={master.volume} meter="master" onChange={(volume) => studio.gestureUpdate((p) => ({ ...p, master: { ...p.master, volume } }))} />
        <div dir="ltr" className="text-center text-[11px] font-bold tabular-nums text-ink">{faderDb(master.volume)}</div>
        <button aria-pressed={master.limiter} title="מונע צרימה בשיאים" onClick={() => studio.commit("מגביל", (p) => ({ ...p, master: { ...p.master, limiter: !p.master.limiter } }))} className={`rounded py-1 text-[11px] font-bold ${master.limiter ? "bg-brand/20 text-brand" : "bg-soft text-mute"}`}>מגביל</button>
      </div>
      {project.tracks.map(strip)}
      <button className="flex w-20 shrink-0 flex-col items-center justify-center gap-1.5 text-xs font-bold text-mute hover:bg-soft hover:text-ink" onClick={() => pick(studio.addTrack("audio").id)}><Plus size={18} />ערוץ חדש</button>
    </div>
  );
}
