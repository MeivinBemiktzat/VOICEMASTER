import { useEffect, useMemo, type ReactNode } from "react";
import { FileAudio, Upload, X } from "lucide-react";
import type { Track } from "../lib/types";
import { useAppStore } from "../lib/AppStore";
import AudioPlayer from "./AudioPlayer";

export interface PickedFile { blob: Blob; name: string; duration?: number; track?: Track }
/** בחירת קובץ שמע מהמחשב או מהספרייה, עם נגן. */
export default function FilePick({ label, hint, value, onPick, filter, testId, extra }: { label: string; hint: string; value: PickedFile | null; onPick: (file: PickedFile | null) => void; filter?: (track: Track) => boolean; testId: string; extra?: ReactNode }) {
  const { tracks } = useAppStore(), url = useMemo(() => (value ? URL.createObjectURL(value.blob) : ""), [value]), mine = filter ? tracks.filter(filter) : tracks;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const take = (f?: File) => { if (f) onPick({ blob: f, name: f.name.replace(/\.[^.]+$/, "") }); };
  return (
    <div>
      <span className="label">{label}</span>
      {value ? <div className="rounded-xl border border-line p-3"><div className="mb-2 flex items-center gap-2"><FileAudio size={18} className="shrink-0 text-brand" /><b className="min-w-0 flex-1 truncate text-ink">{value.name}</b><button type="button" className="btn-icon !size-8" onClick={() => onPick(null)} aria-label={`הסרת ${value.name}`} title="הסרה"><X size={16} /></button></div>
        <AudioPlayer id={`${testId}-${value.name}-${value.blob.size}`} src={url} blob={value.blob} duration={value.duration} title={value.name} compact /></div>
        : <><label className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border-2 border-dashed border-line px-4 py-6 text-center transition-colors hover:border-brand focus-within:border-brand" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files[0]); }}>
          <Upload size={22} className="text-brand" /><b className="text-ink">בחירת קובץ, או גרירה לכאן</b><span className="text-sm text-mute">{hint}</span>
          <input type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac" className="sr-only" data-testid={testId} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} /></label>
          <div className="mt-2 flex flex-wrap gap-2">{mine.length > 0 && <select className="field min-w-0 flex-1" aria-label={`${label}: בחירה מהספרייה`} value="" onChange={(e) => { const t = tracks.find((x) => x.id === e.target.value); if (t) onPick({ blob: t.blob, name: t.title, duration: t.duration, track: t }); }}><option value="">או בחירה מהספרייה</option>{mine.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>}{extra}</div></>}
    </div>
  );
}
