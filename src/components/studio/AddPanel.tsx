import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, Plus, Search, Upload } from "lucide-react";
import * as studio from "../../lib/studio/store";
import { projectEnd } from "../../lib/studio/types";
import { playhead } from "../../lib/studio/player";
import { createSoundEffect, SOUND_EFFECTS } from "../../lib/sfx";
import { useAppStore } from "../../lib/AppStore";
import { useToast } from "../../lib/ToastContext";
import { errorMessage } from "../../lib/useAiAction";
import MusicMaker from "../MusicMaker";
import { KINDS } from "../TrackCard";
import { formatTime } from "../ui";

const TABS = [{ id: "library", label: "ספרייה" }, { id: "sfx", label: "אפקטים" }, { id: "music", label: "מוזיקה" }] as const;

export default function AddPanel({ onFiles }: { onFiles: (files: File[]) => void }) {
  const store = useAppStore(), showToast = useToast();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("library"), [query, setQuery] = useState(""), [adding, setAdding] = useState<string | null>(null);
  const add = async (key: string, action: () => Promise<unknown>) => { if (adding) return; setAdding(key); try { await action(); } catch (error) { showToast(errorMessage(error)); } finally { setAdding(null); } };
  const found = store.tracks.filter((t) => t.title.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="space-y-3">
      <label className="btn btn-outline w-full cursor-pointer"><Upload size={16} />העלאת קובץ שמע<input type="file" accept="audio/*" multiple className="sr-only" onChange={(e) => { onFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} /></label>
      <div className="segmented w-full" role="group" aria-label="מה להוסיף">{TABS.map((t) => <button key={t.id} className="flex-1" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}</div>
      {tab === "library" && (store.tracks.length ? <>
        <div className="relative"><Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-mute" /><input value={query} onChange={(e) => setQuery(e.target.value)} className="field !ps-9" placeholder="חיפוש" aria-label="חיפוש הקלטה" /></div>
        <ul className="space-y-0.5">{found.map((t) => {
          const { icon: Icon } = KINDS[t.kind];
          return <li key={t.id}><button disabled={adding !== null} onClick={() => void add(t.id, () => studio.addAudio({ blob: t.blob, name: t.title, kind: t.kind, origin: `track:${t.id}` }))} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-start hover:bg-soft disabled:opacity-60" title="הוספה לסוף הערוץ">
            <Icon size={16} className="shrink-0 text-mute" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-ink">{t.title}</span>{t.duration ? <span className="text-xs tabular-nums text-mute">{formatTime(t.duration)}</span> : null}</span>{adding === t.id ? <Loader2 size={16} className="animate-spin text-brand" /> : <Plus size={16} className="text-brand" />}
          </button></li>;
        })}</ul>
      </> : <p className="py-4 text-center text-sm leading-6 text-mute">הספרייה ריקה. <Link to="/narration" className="font-bold text-brand underline">הפקת קריינות</Link></p>)}
      {tab === "sfx" && <><p className="text-xs text-mute">האפקט נוסף במיקום הסמן.</p><div className="grid grid-cols-2 gap-1.5">{SOUND_EFFECTS.map((name) => <button key={name} disabled={adding !== null} className="btn btn-quiet !px-2" onClick={() => void add(name, async () => studio.addAudio({ blob: await createSoundEffect(name), name, kind: "effect" }, { start: playhead() }))}>{adding === name && <Loader2 size={14} className="animate-spin" />}{name}</button>)}</div></>}
      {tab === "music" && <MusicMaker submitLabel="יצירה והוספה לציר" seconds={Math.min(300, Math.max(20, Math.ceil((projectEnd(studio.getStudio().project) + 1.5) / 5) * 5))} onReady={async (result, seconds) => {
        const saved = await store.addTrack({ blob: result.blob, duration: seconds, title: result.name, voice: "מוזיקה", style: "", kind: "music" });
        await studio.addAudio({ blob: result.blob, name: result.name, kind: "music", origin: `track:${saved.id}` }, { start: 0 });
        showToast("המוזיקה נוספה לציר", "success");
      }} />}
    </div>
  );
}
