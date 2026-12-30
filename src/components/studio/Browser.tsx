import { useEffect, useRef, useState, type ReactNode } from "react";
import { AudioLines, AudioWaveform, ChevronDown, ChevronLeft, Drum, FileAudio, FolderOpen, Library, Loader2, Music, Pause, Piano, Play, Plus, Search, SlidersHorizontal, Sparkles, SquarePen, Upload, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import * as studio from "../../lib/studio/store";
import { useStudio } from "../../lib/studio/store";
import { patternIdOf, projectEnd } from "../../lib/studio/types";
import { allEffects, isLiveEffect } from "../../lib/studio/effects";
import { BEATS } from "../../lib/studio/patterns";
import { PRESETS } from "../../lib/studio/instruments";
import { DRAG_TYPE, MEDIA_FILES, editableMood, itemKey, placeItem, previewPosition, togglePreview, usePreview, type BrowserItem } from "../../lib/studio/browser";
import { AMBIENT, SOUND_EFFECTS } from "../../lib/sfx";
import { elevenSound } from "../../lib/elevenlabs";
import { decodeBlob } from "../../lib/studio/engine";
import { useAiAction } from "../../lib/useAiAction";
import { MOODS } from "../../lib/music";
import { useAppStore } from "../../lib/AppStore";
import { useToast } from "../../lib/ToastContext";
import { errorMessage } from "../../lib/useAiAction";
import MusicMaker from "../MusicMaker";
import SoundLibrary, { FavoriteButton, SoundSource, soundLength } from "../SoundLibrary";
import { searchSounds, useSounds, type Sound } from "../../lib/soundLibrary";
import { formatTime } from "../ui";

type Entry = BrowserItem & { note?: string };
interface Section { id: string; label: string; icon: LucideIcon; items: Entry[]; hint?: string; extra?: ReactNode; silent?: boolean; count?: number }

function PreviewBar({ onToggle, sound }: { onToggle: () => void; sound?: Sound }) {
  const preview = usePreview(), canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const el = canvas.current, ctx = el?.getContext("2d");
      if (!el || !ctx) return;
      const w = (el.width = el.clientWidth * 2), h = (el.height = el.clientHeight * 2), css = getComputedStyle(el), peaks = preview?.peaks;
      if (peaks) for (let x = 0; x < w; x += 4) {
        const at = x / w; let peak = 0;
        for (let i = Math.floor(at * peaks.length); i < Math.min(peaks.length, Math.ceil((at + 4 / w) * peaks.length)); i++) peak = Math.max(peak, peaks[i]);
        ctx.fillStyle = preview!.playing && at * preview!.duration <= previewPosition() ? `rgb(${css.getPropertyValue("--brand")})` : `rgb(${css.getPropertyValue("--mute")})`;
        const size = Math.max(2, peak * h * 0.92); ctx.fillRect(x, (h - size) / 2, 2.6, size);
      }
      if (preview?.playing) raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [preview]);
  if (!preview) return null;
  return (
    <div className="border-t border-line p-2.5">
      <div className="flex items-center gap-2"><button className="btn-icon !size-8" onClick={onToggle} aria-label={preview.playing ? "עצירת ההאזנה" : "האזנה"}>{preview.playing ? (preview.peaks ? <Pause size={16} /> : <Loader2 size={16} className="animate-spin" />) : <Play size={16} />}</button><span className="min-w-0 flex-1 truncate text-xs font-bold text-ink">{preview.name}</span><span className="text-xs tabular-nums text-mute">{preview.duration ? formatTime(preview.duration) : ""}</span></div>
      <canvas ref={canvas} dir="ltr" className="mt-1.5 h-10 w-full" />
      {sound && <p className="mt-1 truncate text-[11px] text-mute">מקור: <SoundSource sound={sound} /> · CC0</p>}
    </div>
  );
}

/** אפקט קולי לפי תיאור חופשי, דרך ElevenLabs. נשמר בספרייה ונוסף לציר. */
function SoundMaker() {
  const { apiOpts, elevenKey, addTrack } = useAppStore(), [prompt, setPrompt] = useState(""), [seconds, setSeconds] = useState(0), { run, loadingKey, cancel } = useAiAction("studio-sound"), showToast = useToast();
  const create = () => void run("sound", (signal) => elevenSound(prompt.trim(), seconds || undefined, { ...apiOpts, signal }), async (blob) => {
    const { duration } = await decodeBlob(blob), title = prompt.trim().slice(0, 50), saved = await addTrack({ blob, duration, title, voice: "אפקט קולי", style: "", kind: "audio" });
    await studio.addAudio({ blob, name: title, kind: "effect", origin: `track:${saved.id}` });
    showToast("הצליל נוסף לציר", "success");
  });
  return (
    <details className="mt-2 rounded-lg border border-line p-2.5"><summary className="cursor-pointer text-xs font-bold text-ink">יצירה לפי תיאור</summary>
      {elevenKey ? <div className="mt-2.5 space-y-2">
        <textarea className="field resize-y" rows={2} value={prompt} maxLength={450} onChange={(e) => setPrompt(e.target.value)} placeholder="למשל: דלת עץ כבדה נפתחת באיטיות" aria-label="תיאור הצליל" />
        <select className="field" aria-label="אורך הצליל" value={seconds} onChange={(e) => setSeconds(+e.target.value)}><option value={0}>אורך אוטומטי</option>{[1, 2, 3, 5, 10, 15, 22, 30].map((s) => <option key={s} value={s}>{s === 1 ? "שנייה" : `${s} שניות`}</option>)}</select>
        {loadingKey ? <button className="btn btn-quiet w-full" onClick={cancel}><Loader2 size={15} className="animate-spin" />עצירה</button> : <button className="btn btn-primary w-full" disabled={!prompt.trim()} onClick={create}>יצירה והוספה לציר</button>}
        <p className="text-[11px] leading-4 text-mute">צורך קרדיטים מחשבון ElevenLabs.</p>
      </div> : <p className="mt-2 text-xs leading-5 text-mute">דורש מפתח ElevenLabs. <Link to="/settings/keys" className="font-bold text-brand underline">הוספה</Link></p>}
    </details>
  );
}

export default function Browser({ onFiles }: { onFiles: (files: File[]) => void }) {
  const store = useAppStore(), { project, sources } = useStudio(), showToast = useToast(), preview = usePreview();
  const [open, setOpen] = useState<Set<string>>(() => new Set(["library", "sounds"])), [query, setQuery] = useState(""), [adding, setAdding] = useState<string | null>(null), [last, setLast] = useState<Entry | null>(null);
  const [projects, setProjects] = useState<Array<{ id: string; name: string; seconds: number }>>([]);
  const attempt = async (key: string, action: () => unknown) => { if (adding) return; setAdding(key); try { await action(); } catch (error) { showToast(errorMessage(error)); } finally { setAdding(null); } };
  const { sounds } = useSounds();
  const listen = (item: Entry) => { setLast(item); void togglePreview(item, store.tracks).catch((error) => showToast(errorMessage(error))); };
  useEffect(() => { if (open.has("projects")) void studio.listProjects().then((all) => setProjects(all.map((p) => ({ id: p.id, name: p.name, seconds: projectEnd(p) })))).catch(() => undefined); }, [open, project.id]);

  const entry = (s: Sound): Entry => ({ type: "sound", id: s.id, name: s.name, note: soundLength(s.seconds) });
  const used = [...sources.values()].filter((s) => s.kind !== "pattern" && project.clips.some((c) => c.sourceId === s.id));
  const sections: Section[] = [
    { id: "library", label: "הספרייה שלי", icon: Library, hint: "קריינויות, מוזיקה ומיקסים ששמרתם יופיעו כאן.", items: store.tracks.map((t) => ({ type: "track", id: t.id, name: t.title, note: t.duration ? formatTime(t.duration) : "" })) },
    { id: "project", label: "קבצים בפרויקט", icon: FileAudio, hint: "קבצים שהוספתם לציר.", items: used.map((s) => ({ type: "source", id: s.id, name: s.name, note: formatTime(s.duration) })) },
    { id: "sounds", label: "מאגר הצלילים", icon: AudioWaveform, count: sounds.length, items: [], extra: <SoundLibrary query="" row={(s) => row(entry(s))} /> },
    { id: "patterns", label: "התבניות שלי", icon: SquarePen, hint: "צרו מקצב או מנגינה בלשונית מקצבים.", items: project.patterns.map((p) => ({ type: "pattern", id: p.id, name: p.name, note: `${p.bars} תיבות · ${project.clips.filter((c) => patternIdOf(c) === p.id).length} בציר` })) },
    { id: "beats", label: "מקצבים מוכנים", icon: Drum, items: BEATS.map((b) => ({ type: "beat", id: b.id, name: b.label })) },
    { id: "instruments", label: "כלי נגינה", icon: Piano, silent: true, items: PRESETS.map((p) => ({ type: "instrument", id: p.id, name: p.label, note: p.group })) },
    { id: "music", label: "מוזיקה לפי אורך הפרויקט", icon: Music, items: MOODS.map((m) => ({ type: "mood", id: m.id, name: m.label, note: `${m.tempo} BPM` })), extra: (
      <details className="mt-2 rounded-lg border border-line p-2.5"><summary className="cursor-pointer text-xs font-bold text-ink">יצירה לפי תיאור ואורך</summary><div className="mt-3"><MusicMaker submitLabel="יצירה והוספה לציר" seconds={Math.min(300, Math.max(20, Math.ceil((projectEnd(project) + 1.5) / 5) * 5))} onReady={async (result, seconds) => {
        const saved = await store.addTrack({ blob: result.blob, duration: seconds, title: result.name, voice: "מוזיקה", style: "", kind: "music" });
        await studio.addAudio({ blob: result.blob, name: result.name, kind: "music", origin: `track:${saved.id}` }, { start: 0 });
        showToast("המוזיקה נוספה לציר", "success");
      }} /></div></details>) },
    { id: "sfx", label: "צלילים אלקטרוניים", icon: Sparkles, items: SOUND_EFFECTS.map((name) => ({ type: "sfx", id: name, name, note: AMBIENT.has(name) ? "רקע" : undefined })), extra: <SoundMaker /> },
    { id: "effects", label: "אפקטים לערוץ", icon: SlidersHorizontal, silent: true, items: allEffects().filter((e) => isLiveEffect(e.value)).map((e) => ({ type: "effect", id: e.value, name: e.label, note: e.group })) },
  ];
  const q = query.trim().toLowerCase(), found = q ? sections.map((s) => ({ ...s, extra: undefined, hint: undefined, count: undefined, items: s.id === "sounds" ? searchSounds(sounds, q).slice(0, 80).map(entry) : s.items.filter((i) => `${i.name} ${i.note ?? ""}`.toLowerCase().includes(q)) })).filter((s) => s.items.length) : sections;
  const row = (item: Entry, silent?: boolean) => {
    const key = itemKey(item), active = preview?.key === key && preview.playing;
    return (
      <li key={key} draggable onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item)); e.dataTransfer.effectAllowed = "copy"; }} className="group flex cursor-grab items-center rounded-md hover:bg-soft">
        {silent ? <span className="w-2" /> : <button className={`btn-icon !size-8 ${active ? "!text-brand" : ""}`} onClick={() => listen(item)} aria-label={`${active ? "עצירת" : "האזנה"}: ${item.name}`} title="האזנה">{active ? <Pause size={14} /> : <Play size={14} />}</button>}
        <button className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-start text-[13px] text-ink" disabled={adding !== null} onClick={() => (silent ? void attempt(key, () => placeItem(item, store.tracks)) : listen(item))} onDoubleClick={() => { if (!silent) void attempt(key, () => placeItem(item, store.tracks)); }} title={`${item.name} (גרירה לציר או לחיצה על +)`}><span className="min-w-0 flex-1 truncate">{item.name}</span>{item.note && <span className="shrink-0 text-[11px] tabular-nums text-mute">{item.note}</span>}</button>
        {item.type === "sound" && <FavoriteButton sound={item} />}
        {item.type === "mood" && <button className="btn-icon !size-8" title="פתיחה כתווים לעריכה" aria-label={`פתיחת ${item.name} כתווים`} onClick={() => void attempt(key, () => { const p = editableMood(item.id); studio.placePattern(p.id, {}); studio.setView({ dock: "piano" }); })}><Piano size={14} /></button>}
        <button className="btn-icon !size-8 text-brand" disabled={adding !== null} onClick={() => void attempt(key, () => placeItem(item, store.tracks))} aria-label={`הוספת ${item.name}`} title={item.type === "effect" ? "הוספה לערוץ המסומן" : item.type === "instrument" ? "הוספה לתבנית" : "הוספה לציר"}>{adding === key ? <Loader2 size={14} className="animate-spin" /> : <Plus size={15} />}</button>
      </li>
    );
  };
  return (
    <div className="flex h-full min-h-0 flex-col" data-guide="studio.browser">
      <div className="space-y-2 border-b border-line p-2.5">
        <label className="btn btn-outline w-full cursor-pointer !min-h-9" data-guide="studio.upload"><Upload size={15} />העלאת קובץ שמע<input type="file" accept={MEDIA_FILES} multiple className="sr-only" onChange={(e) => { onFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} /></label>
        <div className="relative"><Search size={14} className="absolute start-2.5 top-1/2 -translate-y-1/2 text-mute" /><input value={query} onChange={(e) => setQuery(e.target.value)} className="field !py-1.5 !ps-8" placeholder="חיפוש צלילים, כלים והקלטות" aria-label="חיפוש בדפדפן" /></div>
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-1.5">
        {found.map(({ id, label, icon: Icon, items, hint, extra, silent, count }) => {
          const expanded = !!q || open.has(id);
          return (
            <section key={id} data-guide={`studio.browser.${id}`}>
              <button aria-expanded={expanded} onClick={() => setOpen((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; })} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-start text-[13px] font-bold text-ink hover:bg-soft">{expanded ? <ChevronDown size={14} className="text-mute" /> : <ChevronLeft size={14} className="text-mute" />}<Icon size={16} className="text-brand" /><span className="flex-1">{label}</span><span className="text-[11px] font-normal tabular-nums text-mute">{count ?? (items.length || "")}</span></button>
              {expanded && <div className="ms-3 border-s border-line ps-1.5">{items.length ? <ul>{items.map((i) => row(i, silent))}</ul> : hint && <p className="px-2 py-1.5 text-xs leading-5 text-mute">{hint}</p>}{extra}</div>}
            </section>
          );
        })}
        {!q && <section>
          <button aria-expanded={open.has("projects")} onClick={() => setOpen((s) => { const next = new Set(s); if (!next.delete("projects")) next.add("projects"); return next; })} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-start text-[13px] font-bold text-ink hover:bg-soft">{open.has("projects") ? <ChevronDown size={14} className="text-mute" /> : <ChevronLeft size={14} className="text-mute" />}<FolderOpen size={16} className="text-brand" /><span className="flex-1">פרויקטים</span></button>
          {open.has("projects") && <ul className="ms-3 border-s border-line ps-1.5">{projects.map((p) => <li key={p.id}><button disabled={p.id === project.id} onClick={() => void attempt(p.id, () => studio.openProject(p.id))} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-start text-[13px] text-ink hover:bg-soft disabled:text-brand"><AudioLines size={14} className="text-mute" /><span className="min-w-0 flex-1 truncate">{p.name}</span><span className="text-[11px] tabular-nums text-mute">{p.id === project.id ? "פתוח" : formatTime(p.seconds)}</span></button></li>)}</ul>}
        </section>}
        {q && !found.length && <p className="p-4 text-center text-sm text-mute">לא נמצאו תוצאות</p>}
      </div>
      <PreviewBar sound={last?.type === "sound" ? sounds.find((s) => s.id === last.id) : undefined} onToggle={() => { if (last) listen(last); }} />
    </div>
  );
}
