import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AudioLines, Download, Library, Loader2, Music, Play, RotateCcw } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useToast } from "../lib/ToastContext";
import { errorMessage, useAiAction } from "../lib/useAiAction";
import { buildMix, MIX_DEFAULTS, MIX_PRESETS, mixSource, renderMixFile, type MixSettings } from "../lib/mix";
import { soundBlob, type SoundCategory } from "../lib/soundLibrary";
import { downloadBlob, EXPORT_FORMATS, type ExportFormat } from "../lib/studio/exporter";
import { speechRegions } from "../lib/studio/engine";
import { flushSave, importProject } from "../lib/studio/store";
import type { Source } from "../lib/studio/types";
import AudioPlayer from "../components/AudioPlayer";
import FilePick, { type PickedFile } from "../components/FilePick";
import SoundPicker from "../components/SoundPicker";
import { formatTime, PageHeader, Working } from "../components/ui";

const SAVED = "voicemaster_mix", PREVIEW = 30, ONLY: SoundCategory[] = ["music", "jingles", "ambience", "nature"];
const startSettings = (): MixSettings => { try { const v = JSON.parse(localStorage.getItem(SAVED) || "{}"); return Object.fromEntries(Object.entries(MIX_DEFAULTS).map(([k, d]) => [k, typeof v[k] === typeof d ? v[k] : d])) as unknown as MixSettings; } catch { return MIX_DEFAULTS; } };
function Range({ label, hint, value, min, max, step, show, onChange }: { label: string; hint?: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  return <label className="block"><span className="flex items-baseline justify-between text-sm"><b className="font-medium text-ink">{label}</b><bdi className="tabular-nums text-mute" dir={/[A-Za-z]/.test(show) ? "ltr" : undefined}>{show}</bdi></span><input type="range" className="mt-1.5 w-full accent-brand" min={min} max={max} step={step} value={value} aria-label={label} aria-valuetext={show} onChange={(e) => onChange(Number(e.target.value))} />{hint && <span className="text-xs text-mute">{hint}</span>}</label>;
}
const sec = (v: number) => `${v.toFixed(v < 10 && v % 1 ? 2 : 0)} שנ׳`;

/** העלאת קריינות ומוזיקה, והנמכה אוטומטית של המוזיקה בזמן הדיבור. */
export default function Mix() {
  const store = useAppStore(), toast = useToast(), navigate = useNavigate(), { loadingKey, progress, setProgress, run, cancel } = useAiAction();
  const [voice, setVoice] = useState<PickedFile | null>(null), [music, setMusic] = useState<PickedFile | null>(null), [s, setS] = useState(startSettings), [picking, setPicking] = useState(false), [format, setFormat] = useState<ExportFormat>("mp3");
  const [sources, setSources] = useState<{ voice: Source | null; music: Source | null }>({ voice: null, music: null }), [reading, setReading] = useState(0), [preview, setPreview] = useState<{ url: string; blob: Blob; at: number } | null>(null), [from, setFrom] = useState(0), urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  useEffect(() => { try { localStorage.setItem(SAVED, JSON.stringify(s)); } catch { /* ההגדרות יישארו עד לרענון */ } }, [s]);
  const load = (key: "voice" | "music", file: PickedFile | null) => {
    (key === "voice" ? setVoice : setMusic)(file); setSources((x) => ({ ...x, [key]: null })); setPreview(null); if (key === "voice") setFrom(0);
  };
  useEffect(() => { let on = true; if (voice) { setReading((n) => n + 1); mixSource(voice, "narration").then((v) => { if (on) setSources((x) => ({ ...x, voice: v })); }, (e) => { if (on) { setVoice(null); toast(errorMessage(e)); } }).finally(() => setReading((n) => n - 1)); } return () => { on = false; }; }, [voice, toast]);
  useEffect(() => { let on = true; if (music) { setReading((n) => n + 1); mixSource(music, "music").then((v) => { if (on) setSources((x) => ({ ...x, music: v })); }, (e) => { if (on) { setMusic(null); toast(errorMessage(e)); } }).finally(() => setReading((n) => n - 1)); } return () => { on = false; }; }, [music, toast]);
  const set = (patch: Partial<MixSettings>) => { setS((x) => ({ ...x, ...patch })); setPreview(null); };
  const ready = sources.voice && sources.music ? { voice: sources.voice, music: sources.music } : null, total = ready ? s.intro + ready.voice.duration + s.outro : 0, name = voice ? `${voice.name} עם מוזיקה` : "קריינות עם מוזיקה";
  const built = useMemo(() => (ready ? buildMix(ready.voice, ready.music, s) : null), [sources, s]); // eslint-disable-line react-hooks/exhaustive-deps
  const speech = useMemo(() => (built ? speechRegions(built.project, built.sources, s.sensitivity) : []), [built, s.sensitivity]);
  const listen = () => ready && void run("preview", (signal) => renderMixFile(ready.voice, ready.music, s, { format: "wav", range: { start: from, end: Math.min(total, from + PREVIEW) }, signal }), ({ blob }) => { const url = URL.createObjectURL(blob); urls.current.push(url); setPreview({ url, blob, at: from }); });
  const produce = (to: "download" | "library") => ready && void run(to, (signal) => renderMixFile(ready.voice, ready.music, s, { format, signal, onProgress: (message, fraction) => setProgress({ done: 0, total: 0, message, fraction }) }), async ({ blob, duration }) => {
    if (to === "download") { downloadBlob(blob, `${name}.${EXPORT_FORMATS.find((f) => f.value === format)!.extension}`); return toast("הקובץ מוכן וירד למחשב", "success"); }
    await store.addTrack({ blob, duration, title: name, voice: "מיקס", style: "", kind: "mix" }); toast("המיקס נשמר בספרייה", "success");
  });
  const studio = () => built && void run("studio", async () => { await flushSave(); await importProject({ ...built.project, name }, [...built.sources.values()]); }, () => navigate("/editor"));
  const same = (p: (typeof MIX_PRESETS)[number]) => Object.entries(p.set).every(([k, v]) => s[k as keyof MixSettings] === v);
  return (
    <>
      <PageHeader title="קריינות על מוזיקה" text="מעלים הקלטה ומוזיקה. כשהקריין מדבר המוזיקה יורדת לבד, וכשהוא מפסיק היא חוזרת בהדרגה." />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section className="card space-y-5" aria-label="קבצים">
          <FilePick label="הקריינות" hint="MP3, WAV, M4A ועוד" value={voice} onPick={(f) => load("voice", f)} filter={(t) => t.kind !== "music"} testId="mix-voice" />
          <FilePick label="המוזיקה או השיר" hint="קובץ שלכם, או מנגינה מהמאגר" value={music} onPick={(f) => load("music", f)} filter={(t) => t.kind === "music"} testId="mix-music" extra={<button type="button" className="btn btn-quiet" onClick={() => setPicking(true)}><Music size={16} />מאגר המנגינות</button>} />
          <p className="text-xs leading-5 text-mute">השתמשו במוזיקה שמותר לכם להשתמש בה. המנגינות שבמאגר חופשיות לשימוש (CC0).</p>
        </section>
        <section className="card space-y-5" aria-label="כיוון המיקס" data-guide="mix.settings">
          {reading > 0 && <p role="status" className="flex items-center gap-2 text-sm text-mute"><Loader2 size={16} className="animate-spin text-brand" />קורא את הקובץ</p>}
          {built && <div data-testid="mix-map"><div dir="ltr" className="relative h-14 overflow-hidden rounded-lg bg-soft" role="img" aria-label={`אורך ${formatTime(total)}, ${speech.length} קטעי דיבור`}>
            <div className="absolute inset-x-0 bottom-0 h-9 bg-brand/25" style={{ clipPath: `polygon(0 100%, ${[[0, 0] as const, ...speech.flatMap(([a, b]) => [[a - s.attack, 0], [a, 1], [b + s.hold, 1], [b + s.hold + s.release, 0]] as const), [total, 0] as const].map(([t, low]) => `${Math.max(0, Math.min(100, (t / total) * 100)).toFixed(2)}% ${(low * (1 - 10 ** (-s.duck / 20)) * 85).toFixed(0)}%`).join(", ")}, 100% 100%)` }} />
            {speech.slice(0, 1500).map(([a, b], i) => <span key={i} className="absolute top-1.5 h-2.5 rounded-sm bg-brand" style={{ left: `${(a / total) * 100}%`, width: `max(1px, ${((b - a) / total) * 100}%)` }} />)}
          </div><p className="mt-1.5 flex justify-between text-xs text-mute"><span>למעלה הדיבור שזוהה, למטה עוצמת המוזיקה</span><span className="tabular-nums">{formatTime(total)}</span></p>{!speech.length && <p className="mt-1 text-xs text-danger">לא זוהה דיבור. העלו את הרגישות.</p>}</div>}
          <div><span className="label">סגנון ההנמכה</span><div className="flex flex-wrap gap-1.5">{MIX_PRESETS.map((p) => <button key={p.label} type="button" title={p.hint} aria-pressed={same(p)} onClick={() => set(p.set)} className={`btn !min-h-9 !px-3 !py-1.5 text-sm ${same(p) ? "btn-primary" : "btn-quiet"}`}>{p.label}</button>)}<button type="button" className="btn-icon ms-auto" onClick={() => { setS(MIX_DEFAULTS); setPreview(null); }} title="איפוס הכול" aria-label="איפוס הכול"><RotateCcw size={16} /></button></div></div>
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Range label="עוצמת הקריינות" value={s.voice} min={0} max={1.5} step={0.05} show={`${Math.round(s.voice * 100)}%`} onChange={(v) => set({ voice: v })} />
            <Range label="עוצמת המוזיקה" value={s.music} min={0} max={1.5} step={0.05} show={`${Math.round(s.music * 100)}%`} onChange={(v) => set({ music: v })} />
            <Range label="כמה להנמיך" value={s.duck} min={0} max={30} step={1} show={s.duck ? `-${s.duck} dB` : "ללא"} onChange={(v) => set({ duck: v })} />
            <Range label="רגישות לדיבור" value={s.sensitivity} min={0} max={1} step={0.05} show={`${Math.round(s.sensitivity * 100)}%`} onChange={(v) => set({ sensitivity: v })} />
            <Range label="זמן הירידה" value={s.attack} min={0.05} max={2} step={0.05} show={sec(s.attack)} onChange={(v) => set({ attack: v })} />
            <Range label="זמן החזרה" value={s.release} min={0.1} max={5} step={0.1} show={sec(s.release)} onChange={(v) => set({ release: v })} />
          </div>
          <details><summary className="cursor-pointer text-sm font-bold text-ink">פתיחה, סיום והמתנה</summary><div className="mt-3 grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Range label="המתנה לפני החזרה" value={s.hold} min={0} max={3} step={0.05} show={sec(s.hold)} onChange={(v) => set({ hold: v })} />
            <Range label="מוזיקה לפני הדיבור" value={s.intro} min={0} max={30} step={0.5} show={sec(s.intro)} onChange={(v) => set({ intro: v })} />
            <Range label="מוזיקה אחרי הדיבור" value={s.outro} min={0} max={30} step={0.5} show={sec(s.outro)} onChange={(v) => set({ outro: v })} />
            <Range label="כניסה הדרגתית" value={s.fadeIn} min={0} max={10} step={0.5} show={sec(s.fadeIn)} onChange={(v) => set({ fadeIn: v })} />
            <Range label="יציאה הדרגתית" value={s.fadeOut} min={0} max={10} step={0.5} show={sec(s.fadeOut)} onChange={(v) => set({ fadeOut: v })} />
            <label className="flex cursor-pointer items-center gap-2 self-center text-sm text-ink"><input type="checkbox" className="size-4 accent-brand" checked={s.loop} onChange={(e) => set({ loop: e.target.checked })} />לחזור על המוזיקה עד סוף הדיבור</label></div></details>
          {!ready ? <p className="rounded-lg bg-soft px-3 py-3 text-center text-sm text-mute">בחרו קריינות ומוזיקה כדי להמשיך</p> : loadingKey ? <Working progress={progress} onCancel={cancel} label="מעבד" /> : <div className="space-y-3 border-t border-line pt-5">
            {total > PREVIEW + 5 && <Range label="תחילת ההאזנה" value={Math.min(from, total - 5)} min={0} max={Math.floor(total - 5)} step={1} show={formatTime(from)} onChange={(v) => { setFrom(v); setPreview(null); }} />}
            {preview ? <AudioPlayer id={`mix-${preview.url}`} src={preview.url} blob={preview.blob} title="האזנה מקדימה" /> : <button className="btn btn-quiet w-full" onClick={listen}><Play size={16} className="-scale-x-100" />האזנה מקדימה{total > PREVIEW ? ` (${PREVIEW} שניות)` : ""}</button>}
            <div className="flex flex-wrap items-center gap-2"><div className="segmented" role="group" aria-label="פורמט">{EXPORT_FORMATS.map((f) => <button key={f.value} type="button" title={f.hint} aria-pressed={format === f.value} onClick={() => setFormat(f.value)}>{f.value === "phone" ? "טלפוניה" : f.value.toUpperCase()}</button>)}</div></div>
            <div className="grid gap-2 sm:grid-cols-3"><button className="btn btn-primary" onClick={() => produce("download")}><Download size={16} />הורדה</button><button className="btn btn-outline" onClick={() => produce("library")}><Library size={16} />לספרייה</button><button className="btn btn-outline" onClick={studio}><AudioLines size={16} />לאולפן</button></div></div>}
        </section>
      </div>
      {picking && <SoundPicker title="מאגר המנגינות" only={ONLY} onClose={() => setPicking(false)} onPick={(x) => { setPicking(false); void soundBlob(x.id).then((blob) => load("music", { blob, name: x.name, duration: x.seconds }), (e) => toast(errorMessage(e))); }} />}
    </>
  );
}
