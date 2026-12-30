import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AudioLines, BookHeart, Captions as CaptionsIcon, Check, Download, FileAudio, FileText, Layers, Mic, MoreVertical, Music, Pencil, PhoneOutgoing, Podcast, RotateCcw, Trash2 } from "lucide-react";
import type { Track, TrackKind } from "../lib/types";
import { useAppStore } from "../lib/AppStore";
import { useToast } from "../lib/ToastContext";
import { voiceCatalog } from "../lib/catalogs";
import { errorMessage } from "../lib/useAiAction";
import { openInStudio } from "../lib/studio/store";
import { downloadBlob } from "../lib/studio/exporter";
import { isElevenVoice, knownVoiceName } from "../lib/elevenlabs";
import { providerOf } from "../lib/speech";
import { Captions, hasSpeakers } from "./Captions";
import { captionsToSrt } from "../lib/audio/captions";
import { isDesigned } from "../lib/designedVoices";
import { designedName } from "../lib/designedVoices";
import AudioPlayer from "./AudioPlayer";
import { Menu, formatTime } from "./ui";

export const KINDS: Record<TrackKind, { label: string; icon: typeof Mic }> = {
  story: { label: "סיפור", icon: BookHeart }, narration: { label: "קריינות", icon: Mic }, podcast: { label: "פודקאסט", icon: Podcast }, music: { label: "מוזיקה", icon: Music }, mix: { label: "מיקס", icon: Layers }, audio: { label: "קובץ שמע", icon: FileAudio },
};
const voiceName = (value: string) => value.split(" / ").map((id) => voiceCatalog.find((v) => v.id === id)?.name ?? designedName(id) ?? knownVoiceName(id) ?? (isElevenVoice(id) ? "ElevenLabs" : id)).join(" ו");

/** captions=false: הטקסט כבר מוצג בעמוד, והמילים מסומנות בו. */
export default function TrackCard({ track, captions = true }: { track: Track; captions?: boolean }) {
  const store = useAppStore(), showToast = useToast(), navigate = useNavigate();
  const [title, setTitle] = useState<string | null>(null), [showText, setShowText] = useState(false), [adding, setAdding] = useState(false);
  const { icon: Icon, label } = KINDS[track.kind] ?? KINDS.narration, style = store.allStyles.find((s) => s.value === track.style)?.label ?? "";
  const extension = track.blob.type.includes("mpeg") ? "mp3" : "wav";
  const attempt = async (action: () => Promise<unknown>) => { try { await action(); } catch (error) { showToast(errorMessage(error)); } };
  const toStudio = async () => {
    setAdding(true);
    await attempt(async () => { const { existed } = await openInStudio(track); if (existed) showToast("ההקלטה כבר נמצאת בפרויקט, וסומנה על הציר", "success"); navigate("/editor"); });
    setAdding(false);
  };
  const rename = () => void attempt(async () => { if (title?.trim()) await store.renameTrack(track.id, title); setTitle(null); });

  return (
    <article className="glass rounded-xl p-3.5">
      <div className="flex items-start gap-3">
        <Icon size={18} className="mt-1 shrink-0 text-brand" aria-label={label} />
        <div className="min-w-0 flex-1">
          {title === null ? <h3 className="truncate font-bold text-ink">{track.title}</h3>
            : <div className="flex gap-1"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") rename(); if (e.key === "Escape") setTitle(null); }} className="field !py-1.5" aria-label="שם ההקלטה" /><button className="btn-icon" onClick={rename} aria-label="שמירת השם"><Check size={17} /></button></div>}
          <p className="mt-0.5 text-xs leading-5 text-mute">{[voiceName(track.voice), style, track.duration ? formatTime(track.duration) : "", track.model, new Date(track.createdAt).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      <div className="mt-3"><AudioPlayer id={track.id} src={track.url} blob={track.blob} duration={track.duration} title={track.title} /></div>
      {captions && !showText && <Captions track={track} />}
      <div className="mt-2.5 flex items-center gap-1">
        <button className="btn btn-quiet !min-h-9 !px-3" disabled={adding} onClick={() => void toStudio()}><AudioLines size={16} />עריכה באולפן</button>
        <span className="flex-1" />
        {track.sourceText && <button className="btn-icon" aria-pressed={showText} onClick={() => setShowText((s) => !s)} title="הטקסט" aria-label="הטקסט"><FileText size={17} /></button>}
        <button className="btn-icon" onClick={() => setTitle(track.title)} title="שינוי שם" aria-label="שינוי שם"><Pencil size={16} /></button>
        <button className="btn-icon" onClick={() => downloadBlob(track.blob, `${track.title}.${extension}`)} title="הורדה" aria-label="הורדה"><Download size={17} /></button>
        <Menu align="end" button={(p) => <button className="btn-icon" {...p} title="פעולות נוספות" aria-label={`פעולות נוספות עבור ${track.title}`}><MoreVertical size={17} /></button>}>
          <button className="menu-item" onClick={() => navigate(`/phone?track=${track.id}`)}><PhoneOutgoing size={16} />שליחה למערכת הטלפונית</button>
          <button className="menu-item" onClick={() => navigate(`/tools?track=${track.id}`)}><CaptionsIcon size={16} />תמלול ועיבוד</button>
          {track.timing?.length && track.sourceText ? <button className="menu-item" onClick={() => downloadBlob(new Blob(["\uFEFF", captionsToSrt(track.sourceText!, track.timing!, track.duration ?? 0, hasSpeakers(track))], { type: "application/x-subrip;charset=utf-8" }), `${track.title}.srt`)}><FileText size={16} />הורדת כתוביות (SRT)</button> : null}
          {track.kind === "narration" && track.sourceText && <button className="menu-item" onClick={() => { store.setDraftText(track.sourceText!); store.setStyle(track.style); if (providerOf(track.voice) === "gemini" ? voiceCatalog.some((v) => v.id === track.voice) || isDesigned(track.voice) : store.elevenKey) store.setVoice(track.voice); navigate("/narration"); }}><RotateCcw size={16} />עריכת הטקסט והפקה מחדש</button>}
        </Menu>
        <button className="btn-icon hover:!text-danger" onClick={() => { if (window.confirm(`למחוק את "${track.title}" מהספרייה?`)) void attempt(() => store.removeTrack(track.id)); }} title="מחיקה" aria-label="מחיקה"><Trash2 size={17} /></button>
      </div>
      {showText && <Captions track={track} always />}
    </article>
  );
}
