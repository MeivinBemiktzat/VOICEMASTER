import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AudioLines, Check, ChevronDown, CircleSlash, Download, Loader2, PhoneOutgoing, TriangleAlert } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useToast } from "../lib/ToastContext";
import type { AgentStep } from "../lib/agent/agent";
import { downloadBlob } from "../lib/studio/exporter";
import { openInStudio } from "../lib/studio/store";
import { errorMessage } from "../lib/useAiAction";
import { Captions } from "./Captions";
import AudioPlayer from "./AudioPlayer";

/** הקלטה מהספרייה, מושמעת בתוך השיחה. */
export function ChatAudio({ id }: { id: string }) {
  const { tracks, storageReady } = useAppStore(), track = tracks.find((t) => t.id === id), navigate = useNavigate(), toast = useToast();
  if (!track) return storageReady ? <p className="rounded-xl border border-dashed border-line px-3 py-2 text-xs text-mute">ההקלטה נמחקה מהספרייה.</p> : null;
  const edit = async () => { try { await openInStudio(track); navigate("/editor"); } catch (error) { toast(errorMessage(error)); } };
  return (
    <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-2.5 shadow-sm" data-testid="chat-audio">
      <div className="mb-1.5 flex items-center gap-0.5 ps-1.5"><b className="min-w-0 flex-1 truncate text-sm text-ink">{track.title}</b>
        <button className="btn-icon !size-8" onClick={() => void edit()} title="עריכה באולפן" aria-label={`עריכת ${track.title} באולפן`}><AudioLines size={15} /></button>
        <button className="btn-icon !size-8" onClick={() => navigate(`/phone?track=${track.id}`)} title="שליחה למערכת הטלפונית" aria-label={`שליחת ${track.title} למערכת הטלפונית`}><PhoneOutgoing size={15} /></button>
        <button className="btn-icon !size-8" onClick={() => downloadBlob(track.blob, `${track.title}.${track.blob.type.includes("mpeg") ? "mp3" : "wav"}`)} title="הורדה" aria-label={`הורדת ${track.title}`}><Download size={15} /></button></div>
      <AudioPlayer id={track.id} src={track.url} blob={track.blob} duration={track.duration} title={track.title} compact />
      <Captions track={track} />
    </div>
  );
}

function StepLine({ step }: { step: AgentStep }) {
  const icon = step.status === "running" ? <Loader2 size={14} className="animate-spin text-brand" /> : step.status === "done" ? <Check size={14} className="text-ok" />
    : step.status === "cancelled" ? <CircleSlash size={14} className="text-mute" /> : <TriangleAlert size={14} className="text-danger" />;
  return (
    <li className="flex items-start gap-2 text-xs leading-5">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0 text-mute"><span className="font-bold text-ink">{step.label}</span>{step.detail && <span className="block break-words">{step.detail}</span>}</span>
    </li>
  );
}
/** מה הסוכן עושה. בזמן העבודה מוצג השלב הנוכחי, ובסיום הכול מתקפל לשורה אחת. */
export function ChatSteps({ steps, live }: { steps: AgentStep[]; live: boolean }) {
  const failed = steps.filter((s) => s.status === "error").length, [open, setOpen] = useState(false), current = live ? steps[steps.length - 1] : undefined;
  useEffect(() => { if (!live && failed === steps.length && failed) setOpen(true); }, [failed, live, steps.length]);
  if (!steps.length) return null;
  const percent = current?.status === "running" && current.fraction !== undefined ? Math.round(Math.min(0.99, current.fraction) * 100) : null;
  const title = current ? `${current.label}${current.detail && current.status !== "error" ? `: ${current.detail}` : ""}` : `${steps.length === 1 ? steps[0].label : `${steps.length} פעולות`}${failed && steps.length > 1 ? `, ${failed} לא הצליחו` : ""}`;
  return (
    <div className="w-fit max-w-full rounded-xl border border-line bg-surface/90">
      <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-start text-xs text-mute hover:text-ink" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {current ? current.status === "running" ? <Loader2 size={14} className="shrink-0 animate-spin text-brand" /> : <Check size={14} className="shrink-0 text-ok" /> : failed ? <TriangleAlert size={14} className="shrink-0 text-danger" /> : <Check size={14} className="shrink-0 text-ok" />}
        <span className="min-w-0 flex-1 truncate font-bold">{title}</span>{percent !== null && <span className="tabular-nums text-ink" data-testid="step-percent">{percent}%</span>}<ChevronDown size={14} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {percent !== null && <div role="progressbar" aria-label={current!.label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="mx-3 mb-2 h-1 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${percent}%` }} /></div>}
      {open && <ul className="space-y-1.5 border-t border-line px-3 py-2.5">{steps.map((s) => <StepLine key={s.id} step={s} />)}</ul>}
    </div>
  );
}

/** הקראת תשובה בקול המובנה של המכשיר, בלי עלות. מוצג רק כשיש במכשיר קול עברי. */
export function useReader() {
  const [ready, setReady] = useState(false), [reading, setReading] = useState<string | null>(null), synth = typeof speechSynthesis === "undefined" ? null : speechSynthesis;
  useEffect(() => {
    if (!synth) return;
    const check = () => setReady(synth.getVoices().some((v) => /^(he|iw)/i.test(v.lang)));
    check(); synth.addEventListener?.("voiceschanged", check);
    return () => { synth.removeEventListener?.("voiceschanged", check); synth.cancel(); };
  }, [synth]);
  const read = (id: string, text: string) => {
    if (!synth) return;
    synth.cancel();
    if (reading === id) return setReading(null);
    const speech = new SpeechSynthesisUtterance(text), voice = synth.getVoices().find((v) => /^(he|iw)/i.test(v.lang));
    speech.lang = "he-IL"; if (voice) speech.voice = voice;
    speech.onend = speech.onerror = () => setReading((r) => (r === id ? null : r));
    setReading(id); synth.speak(speech);
  };
  return { ready, reading, read };
}
