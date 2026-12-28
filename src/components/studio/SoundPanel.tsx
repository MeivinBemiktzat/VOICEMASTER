import { RotateCcw, Upload } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { useStudio } from "../../lib/studio/store";
import { isDrum, paramsOf, presetDef, PRESETS } from "../../lib/studio/instruments";
import { isBlackKey, keyName, mapChannel } from "../../lib/studio/patterns";
import { previewNote } from "../../lib/studio/patternPlayer";
import type { Channel, SynthParams } from "../../lib/studio/types";
import { useToast } from "../../lib/ToastContext";
import { errorMessage } from "../../lib/useAiAction";
import Knob from "./Knob";
import PatternBar from "./PatternBar";
import { PRESET_GROUPS } from "./Rack";

type Spec = [key: keyof SynthParams, label: string, min: number, max: number, step: number, log: boolean, format: (v: number) => string];
const pct = (v: number) => `${Math.round(v * 100)}%`, sec = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);
const TONE: Spec[] = [["cutoff", "פתיחות", 80, 18000, 10, true, (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${v} Hz`)], ["resonance", "תהודה", 0.1, 15, 0.1, true, (v) => v.toFixed(1)], ["drive", "עיוות", 0, 1, 0.02, false, pct]];
const SHAPE: Spec[] = [["attack", "כניסה", 0.001, 3, 0.001, true, sec], ["decay", "דעיכה", 0.02, 4, 0.01, true, sec], ["sustain", "המשך", 0, 1, 0.02, false, pct], ["release", "שחרור", 0.01, 4, 0.01, true, sec]];
const SPACE: Spec[] = [["reverb", "הדהוד", 0, 1, 0.02, false, pct], ["delay", "הד בקצב", 0, 1, 0.02, false, pct]], MOVE: Spec[] = [["tune", "כיוון", -24, 24, 1, false, (v) => (v > 0 ? `+${v}` : `${v}`)], ["vibrato", "ויברטו", 0, 1, 0.02, false, pct]];

/** עיצוב הצליל של כלי: מסנן, מעטפת, תנועה ומרחב. */
export default function SoundPanel() {
  const { activeChannel } = useStudio(), pattern = studio.activePattern(), channel = pattern?.channels.find((c) => c.id === activeChannel) ?? pattern?.channels[0], showToast = useToast();
  if (!pattern || !channel) return <div className="h-full"><PatternBar /><p className="p-6 text-center text-sm text-mute">הוסיפו כלי לתבנית כדי לעצב את הצליל שלו.</p></div>;
  const params = paramsOf(channel), def = presetDef(channel.preset), change = (fn: (c: Channel) => Channel, label?: string) => { const edit = (p: ReturnType<typeof studio.getStudio>["project"]) => mapChannel(p, pattern.id, channel.id, fn); if (label) studio.commit(label, edit); else studio.gestureUpdate(edit); };
  const defaults = paramsOf({ preset: channel.preset, params: {} });
  const group = (title: string, specs: Spec[]) => (
    <fieldset className="rounded-lg border border-line bg-bg/40 px-2 pb-2"><legend className="px-1 text-[11px] font-bold text-mute">{title}</legend><div className="flex">{specs.map(([key, label, min, max, step, log, format]) => <Knob key={key} size={38} label={label} value={params[key]} min={min} max={max} step={step} log={log} reset={defaults[key]} format={format} onChange={(v) => change((c) => ({ ...c, params: { ...c.params, [key]: v } }))} />)}</div></fieldset>
  );
  const keys = Array.from({ length: 25 }, (_, i) => Math.floor(channel.root / 12) * 12 - 12 + i), whites = keys.filter((k) => !isBlackKey(k));
  const load = (file: File) => void studio.addSource({ blob: file, name: file.name.replace(/\.[^.]+$/, ""), kind: "upload" }).then((s) => change((c) => ({ ...c, preset: "sample", sampleId: s.id, name: s.name, params: {} }), "דגימה")).catch((e) => showToast(errorMessage(e)));
  return (
    <div className="flex h-full min-h-0 flex-col" data-guide="studio.sound">
      <PatternBar />
      <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-auto p-3">
        <div className="flex flex-wrap items-center gap-2">
          <select className="field !w-40 !py-1.5" aria-label="הכלי" value={channel.id} onChange={(e) => studio.setStudio({ activeChannel: e.target.value })}>{pattern.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select className="field !w-44 !py-1.5" aria-label="צליל מוכן" value={channel.preset} onChange={(e) => { const next = presetDef(e.target.value); change((c) => ({ ...c, preset: next.id, name: c.name === def.label || c.preset === "sample" ? next.label : c.name, params: {} }), "החלפת צליל"); }}>{channel.preset === "sample" && <option value="sample">קובץ שלי</option>}{PRESET_GROUPS.map((g) => <optgroup key={g} label={g}>{PRESETS.filter((p) => p.group === g).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</optgroup>)}</select>
          <label className="btn btn-outline !min-h-9 cursor-pointer !px-3 text-xs"><Upload size={14} />טעינת דגימה<input type="file" accept="audio/*" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) load(file); }} /></label>
          <button className="btn btn-quiet !min-h-9 !px-3 text-xs" onClick={() => change((c) => ({ ...c, params: {} }), "איפוס צליל")}><RotateCcw size={14} />איפוס</button>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isDrum(channel) && group("צבע", TONE)}
          {isDrum(channel) ? group("תוף", [["decay", "אורך", 0.1, 1.5, 0.02, true, pct], ["drive", "עיוות", 0, 1, 0.02, false, pct]]) : group("מעטפת", SHAPE)}
          {group("תנועה", isDrum(channel) ? [MOVE[0]] : MOVE)}{group("מרחב", SPACE)}
          <fieldset className="rounded-lg border border-line bg-bg/40 px-2 pb-2"><legend className="px-1 text-[11px] font-bold text-mute">יציאה</legend><div className="flex"><Knob size={38} label="עוצמה" value={channel.volume} min={0} max={1.5} step={0.01} reset={0.8} format={pct} onChange={(volume) => change((c) => ({ ...c, volume }))} /><Knob size={38} label="איזון" value={channel.pan} min={-1} max={1} step={0.05} reset={0} format={(v) => (v ? `${v < 0 ? "L" : "R"}${Math.round(Math.abs(v) * 100)}` : "C")} onChange={(pan) => change((c) => ({ ...c, pan }))} /></div></fieldset>
        </div>
        <div dir="ltr" className="relative h-20 w-full max-w-2xl select-none" aria-label="מקלדת להאזנה">
          <div className="flex h-full">{whites.map((k) => <button key={k} aria-label={keyName(k)} onPointerDown={(e) => { e.preventDefault(); void previewNote(channel, k, 0.6).catch(() => undefined); }} className="flex flex-1 items-end justify-center rounded-b border border-[#c9ccdd] bg-[#f8f9ff] pb-1 text-[10px] text-[#23253a] active:bg-[#cfd3ff]">{k % 12 === 0 ? keyName(k) : ""}</button>)}</div>
          {keys.filter(isBlackKey).map((k) => <button key={k} aria-label={keyName(k)} onPointerDown={(e) => { e.preventDefault(); void previewNote(channel, k, 0.6).catch(() => undefined); }} className="absolute top-0 h-12 rounded-b bg-[#1c1e30] active:bg-[#4348d6]" style={{ width: `${60 / whites.length}%`, left: `${(whites.filter((w) => w < k).length - 0.3) * (100 / whites.length)}%` }} />)}
        </div>
      </div>
    </div>
  );
}
