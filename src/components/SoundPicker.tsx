import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Play, Search, Square, X } from "lucide-react";
import { soundUrl, type Sound, type SoundCategory } from "../lib/soundLibrary";
import SoundLibrary, { FavoriteButton, soundLength, SoundSource } from "./SoundLibrary";

/** בחירת צליל או מנגינה מהמאגר, עם האזנה מקדימה. */
export default function SoundPicker({ title, only, onPick, onClose }: { title: string; only?: SoundCategory[]; onPick: (sound: Sound) => void; onClose: () => void }) {
  const [query, setQuery] = useState(""), [playing, setPlaying] = useState<Sound | null>(null), audio = useRef<HTMLAudioElement | null>(null);
  const halt = () => { audio.current?.pause(); audio.current = null; setPlaying(null); };
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", key); return () => { document.removeEventListener("keydown", key); audio.current?.pause(); }; }, [onClose]);
  const listen = (s: Sound) => { const same = playing?.id === s.id; halt(); if (same) return; const el = new Audio(soundUrl(s.id)); audio.current = el; el.onended = el.onerror = () => { if (audio.current === el) halt(); }; setPlaying(s); void el.play().catch(() => undefined); };
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/55 sm:items-center sm:p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-2xl border border-line bg-surface shadow-2xl sm:rounded-2xl">
        <header className="flex items-center gap-2 border-b border-line p-3"><h2 className="ps-1 font-bold text-ink">{title}</h2><div className="relative ms-auto w-44"><Search size={14} className="absolute start-2.5 top-1/2 -translate-y-1/2 text-mute" /><input autoFocus className="field !py-1.5 !ps-8 text-sm" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="חיפוש" aria-label="חיפוש צליל" /></div><button className="btn-icon" onClick={onClose} aria-label="סגירה"><X size={18} /></button></header>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-2"><SoundLibrary query={query} only={only} row={(s) => <li key={s.id} className="flex items-center gap-1 rounded-lg px-1 hover:bg-soft"><button className="btn-icon !size-9" onClick={() => listen(s)} aria-label={`${playing?.id === s.id ? "עצירת" : "השמעת"} ${s.name}`}>{playing?.id === s.id ? <Square size={14} /> : <Play size={15} className="-scale-x-100" />}</button><button className="flex min-w-0 flex-1 items-center gap-2 py-2.5 text-start text-sm" onClick={() => onPick(s)} title="בחירה"><b className="truncate font-medium text-ink">{s.name}</b><span className="ms-auto shrink-0 text-xs tabular-nums text-mute">{soundLength(s.seconds)}</span></button><FavoriteButton sound={s} /></li>} /></div>
        {playing && <p className="truncate border-t border-line px-4 py-2 text-xs text-mute">מקור: <SoundSource sound={playing} />, רישיון CC0</p>}
      </section>
    </div>, document.body);
}
