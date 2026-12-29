import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Loader2, Play, Search, Square } from "lucide-react";
import type { VoiceOption } from "../lib/types";
import { searchVoices } from "../lib/catalogs";
import { narrate, providerOf, speechModel } from "../lib/speech";
import { useAppStore } from "../lib/AppStore";
import { useToast } from "../lib/ToastContext";
import { errorMessage } from "../lib/useAiAction";

const GENDERS = [{ value: "all", label: "הכול" }, { value: "male", label: "גבריים" }, { value: "female", label: "נשיים" }] as const;
const SAMPLE = "שלום, כך נשמע הקול שלי בקריינות בעברית.";
const samples = new Map<string, string>();

export default function VoicePicker({ label, voices, loading, value, onChange }: { label: string; voices: VoiceOption[]; loading?: boolean; value: string; onChange: (id: string) => void }) {
  const { apiOpts } = useAppStore(), showToast = useToast();
  const [open, setOpen] = useState(false), [query, setQuery] = useState(""), [gender, setGender] = useState<"all" | "male" | "female">("all");
  const [playing, setPlaying] = useState<string | null>(null), [preparing, setPreparing] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null), audio = useRef<HTMLAudioElement | null>(null), controller = useRef<AbortController | null>(null);
  const current = voices.find((v) => v.id === value), found = useMemo(() => searchVoices(voices, query, gender), [voices, query, gender]);

  const halt = () => { controller.current?.abort(); controller.current = null; audio.current?.pause(); setPlaying(null); setPreparing(null); };
  useEffect(() => () => { controller.current?.abort(); audio.current?.pause(); }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); halt(); };
  }, [open]);

  const preview = async (voice: VoiceOption) => {
    const same = playing === voice.id || preparing === voice.id;
    halt();
    if (same) return;
    const key = `${speechModel(providerOf(voice.id))}|${voice.id}`, mine = new AbortController();
    controller.current = mine; setPreparing(voice.id);
    try {
      // דוגמה מוכנה של הספק חוסכת הפקה בתשלום.
      let url = voice.previewUrl ?? samples.get(key);
      if (!url) { url = URL.createObjectURL((await narrate(SAMPLE, "", voice.id, { ...apiOpts, signal: mine.signal })).blob); samples.set(key, url); }
      if (mine.signal.aborted) return;
      const player = new Audio(url);
      audio.current = player; player.onended = () => setPlaying(null);
      await player.play();
      setPreparing(null); setPlaying(voice.id);
    } catch (error) { if (!mine.signal.aborted) { setPreparing(null); showToast(errorMessage(error)); } }
  };

  return (
    <div className="relative" ref={ref}>
      <span className="label">{label}</span>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`${label}: ${current?.name ?? value}`} className="field flex items-center gap-2 text-start">
        <span className="min-w-0 flex-1 truncate"><b>{current?.name ?? value}</b>{current && <span className="text-mute"> · {current.description}</span>}</span>
        {loading ? <Loader2 size={15} className="animate-spin text-mute" /> : <ChevronDown size={16} className="text-mute" />}
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-30 mt-1.5 rounded-xl border border-line bg-surface p-2 shadow-xl sm:min-w-72">
          <div className="relative mb-2"><Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-mute" /><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} className="field !ps-9" placeholder="שם או אופי" aria-label="חיפוש קול" /></div>
          <div className="segmented mb-2 w-full">{GENDERS.map((g) => <button key={g.value} type="button" className="flex-1" aria-pressed={gender === g.value} onClick={() => setGender(g.value)}>{g.label}</button>)}</div>
          <ul className="scroll-thin max-h-72 overflow-y-auto">
            {found.map((v) => (
              <li key={v.id} className={`flex items-center gap-1 rounded-lg ${v.id === value ? "bg-brand/15" : "hover:bg-soft"}`}>
                <button type="button" className="min-w-0 flex-1 px-3 py-2 text-start text-sm" onClick={() => { onChange(v.id); setOpen(false); }}><b className="text-ink">{v.name}</b><span className="text-mute"> · {v.description}</span></button>
                <button type="button" className="btn-icon !size-8 me-1" onClick={() => void preview(v)} aria-label={`דוגמה של ${v.name}`} title="השמעת דוגמה">{preparing === v.id ? <Loader2 size={15} className="animate-spin" /> : playing === v.id ? <Square size={14} /> : <Play size={15} />}</button>
              </li>
            ))}
            {!found.length && <li className="px-3 py-4 text-center text-sm text-mute">לא נמצא קול מתאים</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
