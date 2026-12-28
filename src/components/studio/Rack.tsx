import { useEffect, useRef } from "react";
import { MoreVertical, Piano, Plus, SlidersHorizontal, Upload } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { useStudio } from "../../lib/studio/store";
import { mapChannel, mapPattern, toggleStep } from "../../lib/studio/patterns";
import { isDrum, PRESETS } from "../../lib/studio/instruments";
import { addInstrument } from "../../lib/studio/browser";
import { onStep, previewNote } from "../../lib/studio/patternPlayer";
import { patternSteps, type Channel, type Note } from "../../lib/studio/types";
import { useToast } from "../../lib/ToastContext";
import { errorMessage } from "../../lib/useAiAction";
import Knob from "./Knob";
import PatternBar from "./PatternBar";
import FixedMenu from "./FixedMenu";

export const PRESET_GROUPS = [...new Set(PRESETS.map((p) => p.group))];
export async function addSample(file: File) {
  const source = await studio.addSource({ blob: file, name: file.name.replace(/\.[^.]+$/, ""), kind: "upload" });
  return addInstrument("sample", { sampleId: source.id, name: source.name });
}

/** מתקן הערוצים: רשת צעדים לכל כלי בתבנית. */
export default function Rack() {
  const { project, activeChannel } = useStudio(), pattern = studio.activePattern(), showToast = useToast(), cursor = useRef<HTMLDivElement>(null);
  const steps = pattern ? patternSteps(pattern, project.beats) : 16, cell = steps > 32 ? 24 : 30;
  useEffect(() => onStep((step) => { const el = cursor.current; if (el) { el.style.display = step < 0 ? "none" : "block"; el.style.transform = `translateX(${Math.floor(step) * (cell + 2)}px)`; } }), [cell]);
  if (!pattern) return <div className="h-full"><PatternBar /><div className="flex flex-col items-center gap-3 p-6"><p className="text-sm text-mute">בונים כאן מקצבים ומנגינות, צעד אחר צעד.</p><button className="btn btn-primary" onClick={() => studio.addPattern()}><Plus size={16} />תבנית ראשונה</button></div></div>;
  const paint = (e: React.PointerEvent, channel: Channel, step: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    studio.setStudio({ activeChannel: channel.id });
    const here = channel.notes.filter((n) => Math.floor(n.step + 0.001) === step);
    if (e.shiftKey && here.length) { studio.commit("עוצמת צעד", (p) => mapChannel(p, pattern.id, channel.id, (c) => ({ ...c, notes: c.notes.map((n) => (here.includes(n) ? { ...n, velocity: n.velocity > 0.9 ? 0.35 : n.velocity > 0.6 ? 1 : 0.8 } : n)) }))); return; }
    const on = !here.length, touched = new Set([step]);
    const apply = () => studio.gestureUpdate((p) => mapChannel(p, pattern.id, channel.id, (c) => [...touched].reduce((ch, s) => (ch.notes.some((n) => Math.floor(n.step + 0.001) === s) === on ? ch : toggleStep(ch, s)), c)));
    studio.beginGesture("צעדים"); apply();
    if (on) void previewNote(channel).catch(() => undefined);
    const move = (ev: PointerEvent) => { const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-step]"); if (el && el.dataset.channel === channel.id && !touched.has(+el.dataset.step!)) { touched.add(+el.dataset.step!); apply(); } };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); studio.endGesture(); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  };
  const setNotes = (channel: Channel, label: string, notes: Note[]) => studio.commit(label, (p) => mapChannel(p, pattern.id, channel.id, (c) => ({ ...c, notes })));
  const fill = (channel: Channel, by: number) => setNotes(channel, "מילוי צעדים", Array.from({ length: Math.ceil(steps / by) }, (_, i) => ({ step: i * by, length: 1, key: channel.root, velocity: 0.8 })));
  const shift = (channel: Channel, by: number) => setNotes(channel, "הסטת צעדים", channel.notes.map((n) => { const step = (n.step + by + steps) % steps; return { ...n, step, length: Math.min(n.length, steps - step) }; }));
  return (
    <div className="flex h-full min-h-0 flex-col" data-guide="studio.rack">
      <PatternBar />
      <div className="scroll-thin min-h-0 flex-1 overflow-auto">
        <div dir="ltr" className="relative w-fit min-w-full py-1.5 pr-3">
          <div className="pointer-events-none absolute inset-y-0 z-[5]" style={{ left: 258 }}><div ref={cursor} className="h-full rounded bg-sun/30" style={{ width: cell, display: "none" }} /></div>
          {pattern.channels.map((channel) => {
            const at = new Map<number, Note>(); channel.notes.forEach((n) => { const s = Math.floor(n.step + 0.001), old = at.get(s); if (!old || old.velocity < n.velocity) at.set(s, n); });
            const patch = (next: Partial<Channel>) => studio.gestureUpdate((p) => mapChannel(p, pattern.id, channel.id, (c) => ({ ...c, ...next })));
            const active = activeChannel === channel.id;
            return (
              <div key={channel.id} className="flex items-center py-[3px]">
                <div dir="rtl" className="sticky left-0 z-10 flex w-[258px] shrink-0 items-center gap-0.5 bg-surface pe-2 ps-1">
                  <button aria-pressed={!channel.mute} aria-label={`${channel.mute ? "הפעלת" : "השתקת"} ${channel.name}`} title="השתקה" onClick={() => studio.commit("השתקת כלי", (p) => mapChannel(p, pattern.id, channel.id, (c) => ({ ...c, mute: !c.mute })))} className="flex size-7 shrink-0 items-center justify-center"><span className={`size-3 rounded-full border-2 ${channel.mute ? "border-line" : "border-ok bg-ok"}`} /></button>
                  <button onClick={() => { studio.setStudio({ activeChannel: channel.id }); void previewNote(channel).catch(() => undefined); }} onDoubleClick={() => studio.setView({ dock: "sound" })} title="לחיצה להשמעה, לחיצה כפולה לעיצוב הצליל" className={`h-8 min-w-0 flex-1 truncate rounded-md border px-2 text-start text-xs font-bold ${active ? "border-brand bg-brand/15 text-ink" : "border-line bg-soft text-ink"}`}>{channel.name}</button>
                  <button className="btn-icon !size-7" title="תווים" aria-label={`תווים: ${channel.name}`} onClick={() => { studio.setStudio({ activeChannel: channel.id }); studio.setView({ dock: "piano" }); }}><Piano size={14} /></button>
                  <button className="btn-icon !size-7" title="עיצוב הצליל" aria-label={`צליל: ${channel.name}`} onClick={() => { studio.setStudio({ activeChannel: channel.id }); studio.setView({ dock: "sound" }); }}><SlidersHorizontal size={14} /></button>
                  <Knob hideLabel size={26} label={`עוצמה: ${channel.name}`} value={channel.volume} min={0} max={1.5} step={0.01} reset={0.8} format={(v) => `${Math.round(v * 100)}%`} onChange={(volume) => patch({ volume })} />
                  <FixedMenu button={(p) => <button {...p} className="btn-icon !size-7" aria-label={`פעולות: ${channel.name}`}><MoreVertical size={14} /></button>}>
                    {[1, 2, 4, 8].map((n) => <button key={n} className="menu-item !py-1.5" onClick={() => fill(channel, n)}>{n === 1 ? "מילוי כל הצעדים" : `מילוי כל ${n} צעדים`}</button>)}
                    <button className="menu-item !py-1.5" onClick={() => shift(channel, -1)}>הסטה צעד אחורה</button><button className="menu-item !py-1.5" onClick={() => shift(channel, 1)}>הסטה צעד קדימה</button>
                    <button className="menu-item !py-1.5" onClick={() => setNotes(channel, "גיוון", channel.notes.map((n) => ({ ...n, velocity: Math.min(1, Math.max(0.2, n.velocity + (Math.random() - 0.5) * 0.3)) })))}>גיוון עוצמות אנושי</button>
                    <button className="menu-item !py-1.5" onClick={() => setNotes(channel, "ניקוי", [])}>ניקוי הצעדים</button>
                    <button className="menu-item !py-1.5 !text-danger" onClick={() => studio.commit("מחיקת כלי", (p) => mapPattern(p, pattern.id, (x) => ({ ...x, channels: x.channels.filter((c) => c.id !== channel.id) })))}>מחיקת הכלי</button>
                  </FixedMenu>
                </div>
                <div className="flex gap-0.5" role="group" aria-label={`צעדים: ${channel.name}`}>
                  {Array.from({ length: steps }, (_, s) => { const n = at.get(s), dim = Math.floor(s / 4) % 2 === 1; return (
                    <button key={s} data-step={s} data-channel={channel.id} aria-pressed={!!n} aria-label={`צעד ${s + 1}`} onPointerDown={(e) => paint(e, channel, s)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); studio.commit("צעד", (p) => mapChannel(p, pattern.id, channel.id, (c) => toggleStep(c, s))); } }}
                      className={`relative h-8 shrink-0 overflow-hidden rounded-[5px] border ${n ? "border-brand bg-brand/30" : dim ? "border-line bg-soft hover:bg-line" : "border-line bg-bg hover:bg-soft"} ${s % (project.beats * 4) === 0 && s ? "ml-0.5" : ""}`} style={{ width: cell - (s % (project.beats * 4) === 0 && s ? 2 : 0), touchAction: "none" }}>{n && <span className="absolute inset-x-0 bottom-0 bg-brand" style={{ height: `${n.velocity * 100}%` }} />}</button>); })}
                </div>
                {!isDrum(channel) && channel.notes.some((n) => n.key !== channel.root) && <span dir="rtl" className="px-2 text-[11px] text-mute">{channel.notes.length} תווים</span>}
              </div>
            );
          })}
          <div dir="rtl" className="sticky left-0 flex w-fit gap-1.5 px-2 pt-2">
            <FixedMenu className="max-h-80 overflow-y-auto" button={(p) => <button {...p} className="btn btn-outline !min-h-8 !px-3 text-xs"><Plus size={14} />הוספת כלי</button>}>{PRESET_GROUPS.map((g) => <div key={g}><p className="px-3 pb-1 pt-2 text-xs font-bold text-mute">{g}</p>{PRESETS.filter((x) => x.group === g).map((x) => <button key={x.id} className="menu-item !py-1.5" onClick={() => addInstrument(x.id)}>{x.label}</button>)}</div>)}</FixedMenu>
            <label className="btn btn-outline !min-h-8 cursor-pointer !px-3 text-xs"><Upload size={14} />דגימה מקובץ<input type="file" accept="audio/*" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void addSample(file).catch((error) => showToast(errorMessage(error))); }} /></label>
            <span className="self-center text-xs text-mute">גרירה מציירת כמה צעדים, Shift ולחיצה משנה עוצמה.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
