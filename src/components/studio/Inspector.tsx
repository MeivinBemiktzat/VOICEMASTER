import { useState } from "react";
import { AudioLines, Combine, Copy, Loader2, Scissors, Sparkles, SplitSquareHorizontal, Trash2, Volume2, VolumeX, Wand2, X } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { useStudio } from "../../lib/studio/store";
import { mapClips, mapTrack } from "../../lib/studio/edits";
import { clipDuration, type Clip, type StudioTrack, type TrackRole } from "../../lib/studio/types";
import { allEffects, customEffects, deleteCustomEffect, effectLabel } from "../../lib/studio/effects";
import { useToast } from "../../lib/ToastContext";
import { errorMessage } from "../../lib/useAiAction";
import Slider from "./Slider";
import EffectRack, { setMasterEffects, setTrackEffects } from "./EffectRack";
import { ROLE } from "./Timeline";
import { formatTime } from "../ui";

const percent = (v: number) => `${Math.round(v * 100)}%`, db = (v: number) => `${v > 0 ? "+" : ""}${v} dB`, secs = (v: number) => `${v.toFixed(2)} s`;

export default function Inspector() {
  const { project, selection, selectedTrack } = useStudio();
  const clips = project.clips.filter((c) => selection.includes(c.id)), track = project.tracks.find((t) => t.id === selectedTrack);
  if (clips.length) return <ClipInspector clips={clips} />;
  if (track) return <TrackInspector track={track} />;
  return (
    <div className="space-y-5">
      <p className="text-sm leading-6 text-mute">בחרו קליפ או ערוץ כדי לערוך אותו.</p>
      <Section title="מאסטר"><MasterControls /></Section>
    </div>
  );
}
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="space-y-3 border-t border-line pt-4 first:border-0 first:pt-0"><h3 className="text-sm font-bold text-ink">{title}</h3>{children}</section>;

function MasterControls() {
  const { project: { master } } = useStudio();
  return (
    <>
      <Slider label="עוצמה כללית" value={master.volume} min={0} max={1.5} step={0.01} reset={1} format={percent} onChange={(volume) => studio.gestureUpdate((p) => ({ ...p, master: { ...p.master, volume } }))} />
      <label className="flex cursor-pointer items-center gap-2 text-sm text-ink"><input type="checkbox" checked={master.limiter} onChange={(e) => studio.commit("מגביל", (p) => ({ ...p, master: { ...p.master, limiter: e.target.checked } }))} className="size-4 accent-brand" />מגביל שמונע צרימה</label>
      <EffectRack list={master.effects} onChange={setMasterEffects} />
    </>
  );
}

function ClipInspector({ clips }: { clips: Clip[] }) {
  const { busy, project } = useStudio(), showToast = useToast(), [, refresh] = useState(0);
  const clip = clips[clips.length - 1], ids = clips.map((c) => c.id), shortest = Math.min(...clips.map(clipDuration));
  const set = (patch: Partial<Clip>) => studio.gestureUpdate((p) => mapClips(p, ids, (c) => ({ ...c, ...patch })));
  const act = async (action: () => unknown, done?: (result: any) => string) => { try { const result = await action(); if (done) showToast(done(result), "success"); } catch (error) { showToast(errorMessage(error)); } };
  const effects = allEffects(), groups = [...new Set(effects.map((e) => e.group))], mine = customEffects();
  const setEffects = (label: string, change: (list: Clip["effects"]) => Clip["effects"]) => studio.updateClips(ids, (c) => ({ effects: change(c.effects) }), label);
  const music = clips.length === 1 && project.tracks.find((t) => t.id === clip.trackId)?.role === "music", working = busy !== null;
  return (
    <div className="space-y-5">
      <div>
        {clips.length === 1 ? <input key={clip.id} defaultValue={clip.name} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== clip.name) studio.updateClips(ids, { name }, "שם קליפ"); }} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} className="field font-bold" aria-label="שם הקליפ" /> : <p className="font-bold text-ink">{clips.length} קליפים נבחרו</p>}
        <p className="mt-1.5 text-xs tabular-nums text-mute">{clips.length === 1 ? <>התחלה <span dir="ltr">{formatTime(clip.start, true)}</span> · אורך <span dir="ltr">{formatTime(clipDuration(clip), true)}</span></> : "כל שינוי יחול על כולם"}</p>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <button className="btn btn-quiet !px-2" onClick={() => studio.updateClips(ids, { muted: !clip.muted }, "השתקת קליפ")}>{clip.muted ? <Volume2 size={15} /> : <VolumeX size={15} />}{clip.muted ? "ביטול השתקה" : "השתקה"}</button>
        <button className="btn btn-quiet !px-2" onClick={() => studio.duplicate(ids)}><Copy size={15} />שכפול</button>
        <button className="btn btn-quiet !px-2" disabled={working} onClick={() => void act(() => studio.normalize(ids), () => "העוצמה אוזנה")}><AudioLines size={15} />איזון עוצמה</button>
        <button className="btn btn-quiet !px-2" onClick={() => void act(() => studio.removeSilence(ids), (saved: number) => (saved > 0.05 ? `קוצרו ${saved.toFixed(1)} שניות של שקט` : "לא נמצאו שקטים ארוכים"))}><Scissors size={15} />הסרת שקטים</button>
        <button className="btn btn-quiet !px-2" aria-pressed={clips.every((c) => c.effects.some((e) => e.type === "denoise"))} onClick={() => { const on = clips.every((c) => c.effects.some((e) => e.type === "denoise")); setEffects("ניקוי רעש", (list) => (on ? list.filter((e) => e.type !== "denoise") : [...list.filter((e) => e.type !== "denoise"), { type: "denoise", amount: 1 }])); }}><Sparkles size={15} />ניקוי רעש</button>
        <button className="btn btn-quiet !px-2" title="חיתוך באמצע כל הפסקה בדיבור" onClick={() => void act(() => studio.splitBySilence(ids), (n: number) => (n ? `נוצרו ${n} חיתוכים` : "לא נמצאו הפסקות ארוכות"))}><SplitSquareHorizontal size={15} />פיצול לפי הפסקות</button>
        {clips.length > 1 && <button className="btn btn-quiet !px-2" onClick={() => void act(() => studio.crossfadeClips(ids))}>מעבר הדרגתי</button>}
        <button className={`btn btn-quiet !px-2 ${clips.length > 1 ? "" : "col-span-2"}`} disabled={working} title="מאחד את הקליפים והאפקטים לקליפ אחד" onClick={() => void act(() => studio.merge(ids), () => "הקליפים אוחדו")}><Combine size={15} />{clips.length > 1 ? "מיזוג" : "קיבוע אפקטים"}</button>
        {music && <button className="btn btn-quiet col-span-2 !px-2" onClick={() => void act(() => studio.fitToProject(clip.id))}><Wand2 size={15} />התאמה לאורך הקריינות</button>}
      </div>
      {busy && <p className="flex items-center gap-2 text-sm text-mute"><Loader2 size={15} className="animate-spin" />{busy}</p>}
      <Section title="צליל">
        <Slider label="עוצמה" value={clip.gain} min={0} max={4} step={0.01} reset={1} format={percent} onChange={(gain) => set({ gain })} />
        <Slider label="מהירות" value={clip.speed} min={0.5} max={2} step={0.01} reset={1} format={(v) => `${v.toFixed(2)}×`} onChange={(speed) => set({ speed })} />
        <label className="flex cursor-pointer items-center gap-2 text-xs text-ink"><input type="checkbox" checked={clip.keepPitch} onChange={(e) => studio.updateClips(ids, { keepPitch: e.target.checked }, "שמירת גובה הקול")} className="size-4 accent-brand" />שמירה על גובה הקול בשינוי מהירות</label>
        <Slider label="גובה (חצאי טונים)" value={clip.pitch} min={-12} max={12} step={0.5} reset={0} format={(v) => (v > 0 ? `+${v}` : String(v))} onChange={(pitch) => set({ pitch })} />
        <Slider label="עלייה הדרגתית" value={clip.fadeIn} min={0} max={Math.min(15, shortest / 2)} step={0.05} reset={0} format={secs} onChange={(fadeIn) => set({ fadeIn })} />
        <Slider label="דעיכה בסוף" value={clip.fadeOut} min={0} max={Math.min(15, shortest / 2)} step={0.05} reset={0} format={secs} onChange={(fadeOut) => set({ fadeOut })} />
      </Section>
      <Section title="אפקטים">
        {clip.effects.map((ref) => (
          <div key={ref.type} className="flex items-end gap-2">
            <div className="min-w-0 flex-1"><Slider label={effectLabel(ref.type)} value={ref.amount} min={0} max={1} step={0.05} reset={1} format={percent} onChange={(amount) => studio.gestureUpdate((p) => mapClips(p, ids, (c) => ({ ...c, effects: c.effects.map((e) => (e.type === ref.type ? { ...e, amount } : e)) })))} /></div>
            <button className="btn-icon !size-7" aria-label={`הסרת ${effectLabel(ref.type)}`} onClick={() => setEffects("הסרת אפקט", (list) => list.filter((e) => e.type !== ref.type))}><X size={14} /></button>
          </div>
        ))}
        <select className="field" value="" aria-label="הוספת אפקט" onChange={(e) => { const type = e.target.value; setEffects(`אפקט ${effectLabel(type)}`, (list) => [...list.filter((x) => x.type !== type), { type, amount: 1 }]); }}>
          <option value="" disabled>הוספת אפקט</option>
          {groups.map((g) => <optgroup key={g} label={g}>{effects.filter((e) => e.group === g && !clip.effects.some((r) => r.type === e.value)).map((e) => <option key={e.value} value={e.value}>{e.label}</option>)}</optgroup>)}
        </select>
        {mine.length > 0 && <details className="text-xs text-mute"><summary className="cursor-pointer font-bold">ניהול אפקטים שהסוכן בנה</summary><ul className="mt-2 space-y-1">{mine.map((e) => <li key={e.id} className="flex items-center justify-between"><span className="text-ink">{e.label}</span><button className="btn-icon !size-7" aria-label={`מחיקת ${e.label}`} onClick={() => { if (window.confirm(`למחוק את האפקט "${e.label}"?`)) { deleteCustomEffect(e.id); refresh((n) => n + 1); } }}><Trash2 size={13} /></button></li>)}</ul></details>}
      </Section>
      <button className="btn btn-outline w-full !text-danger" onClick={() => studio.removeSelected()}><Trash2 size={15} />מחיקה</button>
    </div>
  );
}

function TrackInspector({ track }: { track: StudioTrack }) {
  const set = (patch: Partial<StudioTrack>) => studio.gestureUpdate((p) => mapTrack(p, track.id, patch));
  return (
    <div className="space-y-5">
      <div>
        <p className="font-bold text-ink">{track.name}</p>
        <label className="label mt-3" htmlFor="role">סוג הערוץ</label>
        <select id="role" className="field" value={track.role} onChange={(e) => studio.updateTrack(track.id, { role: e.target.value as TrackRole }, "סוג ערוץ")}>{(Object.keys(ROLE) as TrackRole[]).map((r) => <option key={r} value={r}>{ROLE[r].label}</option>)}</select>
      </div>
      <Section title="מיקס">
        <Slider label="עוצמה" value={track.volume} min={0} max={1.5} step={0.01} reset={1} format={percent} onChange={(volume) => set({ volume })} />
        <Slider label="איזון שמאל / ימין" value={track.pan} min={-1} max={1} step={0.05} reset={0} format={(v) => (v === 0 ? "C" : `${v < 0 ? "L" : "R"}${Math.round(Math.abs(v) * 100)}`)} onChange={(pan) => set({ pan })} />
        <Slider label="הנמכה בזמן דיבור" value={track.duck} min={0} max={30} reset={0} format={(v) => (v ? `-${v} dB` : "כבוי")} onChange={(duck) => set({ duck })} />
        {track.duck > 0 && <>
          <Slider label="זמן ירידה" value={track.duckAttack ?? 0.28} min={0.05} max={2} step={0.05} reset={0.28} format={(v) => `${v.toFixed(2)} שנ׳`} onChange={(duckAttack) => set({ duckAttack })} />
          <Slider label="זמן חזרה" value={track.duckRelease ?? 0.65} min={0.1} max={5} step={0.05} reset={0.65} format={(v) => `${v.toFixed(2)} שנ׳`} onChange={(duckRelease) => set({ duckRelease })} />
          <Slider label="רגישות לדיבור" value={Math.round((track.duckSensitivity ?? 0.5) * 100)} min={0} max={100} reset={50} format={(v) => `${v}%`} onChange={(v) => set({ duckSensitivity: v / 100 })} />
        </>}
        <p className="text-xs leading-5 text-mute">הערוץ יורד לבד כשיש דיבור בערוץ מסוג דיבור, ועולה בחזרה בהפסקות.</p>
      </Section>
      <Section title="אקולייזר">
        <Slider label="נמוכים" value={track.low} min={-15} max={15} step={0.5} reset={0} format={db} onChange={(low) => set({ low })} />
        <Slider label="אמצע" value={track.mid} min={-15} max={15} step={0.5} reset={0} format={db} onChange={(mid) => set({ mid })} />
        <Slider label="גבוהים" value={track.high} min={-15} max={15} step={0.5} reset={0} format={db} onChange={(high) => set({ high })} />
      </Section>
      <Section title="עיבוד">
        <Slider label="סינון רעם ורחש נמוך" value={track.lowCut} min={0} max={400} step={10} reset={0} format={(v) => (v ? `${v} Hz` : "כבוי")} onChange={(lowCut) => set({ lowCut })} />
        <Slider label="דחיסה" value={track.compress} min={0} max={1} step={0.05} reset={0} format={percent} onChange={(compress) => set({ compress })} />
        <Slider label="הדהוד" value={track.reverb} min={0} max={1} step={0.05} reset={0} format={percent} onChange={(reverb) => set({ reverb })} />
      </Section>
      <Section title="אפקטים על הערוץ"><EffectRack list={track.effects} onChange={setTrackEffects(track.id)} /></Section>
    </div>
  );
}
