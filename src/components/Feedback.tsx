import { useCallback, useState } from "react";
import { Loader2, ThumbsDown, ThumbsUp } from "lucide-react";
import { Link } from "react-router-dom";
import { FEEDBACK_REASONS, savedFeedback, sendFeedback, type FeedbackInput, type FeedbackValue } from "../lib/feedback";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";

/** לייק ודיסלייק לתשובה, עם סיבות והסבר. */
export function FeedbackButtons({ value, busy, onPick }: { value?: FeedbackValue; busy: boolean; onPick: (value: FeedbackValue) => void }) {
  return <>{([["up", "תשובה טובה", ThumbsUp], ["down", "תשובה לא טובה", ThumbsDown]] as const).map(([v, label, Icon]) => <button key={v} type="button" className={`btn-icon !size-7 ${value === v ? v === "up" ? "!text-ok" : "!text-danger" : ""}`} aria-pressed={value === v} disabled={busy} onClick={() => onPick(v)} title={label} aria-label={label}><Icon size={13} fill={value === v ? "currentColor" : "none"} /></button>)}</>;
}
export function useFeedback(context: Omit<FeedbackInput, "value" | "reasons" | "note">) {
  const saved = savedFeedback(context.id), { user } = useAuth(), toast = useToast();
  const [value, setValue] = useState<FeedbackValue | undefined>(saved?.value), [open, setOpen] = useState(false), [reasons, setReasons] = useState<string[]>(saved?.reasons ?? []), [note, setNote] = useState(saved?.note ?? ""), [busy, setBusy] = useState(false);
  const send = async (next: FeedbackValue | "none", more: { reasons?: string[]; note?: string } = {}) => {
    setBusy(true);
    try { await sendFeedback({ ...context, value: next, ...more }); setValue(next === "none" ? undefined : next); return true; }
    catch (error) { toast(error instanceof Error ? error.message : "המשוב לא נשלח"); return false; } finally { setBusy(false); }
  };
  const pick = async (next: FeedbackValue) => {
    if (!user) return toast("כדי לשלוח משוב יש להתחבר לחשבון.");
    if (value === next) { setOpen(false); setReasons([]); setNote(""); return void send("none"); }
    setReasons([]);
    if (await send(next)) setOpen(true);
  };
  const reveal = useCallback((el: HTMLFormElement | null) => el?.scrollIntoView({ block: "nearest" }), []);
  const form = open && value ? (
    <form className="max-w-lg space-y-3 rounded-2xl border border-line bg-surface p-3.5" data-testid="feedback-form" ref={reveal} onSubmit={(e) => { e.preventDefault(); void send(value, { reasons, note: note.trim() || undefined }).then((ok) => { if (ok) { setOpen(false); toast("תודה, המשוב נשמר", "success"); } }); }}>
      <p className="text-sm font-bold text-ink">{value === "up" ? "מה היה טוב?" : "מה לא היה טוב?"} <span className="font-normal text-mute">לא חובה</span></p>
      {value === "down" && <div className="flex flex-wrap gap-1.5">{FEEDBACK_REASONS.map((r) => <button key={r} type="button" aria-pressed={reasons.includes(r)} onClick={() => setReasons((v) => (v.includes(r) ? v.filter((x) => x !== r) : [...v, r]))} className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${reasons.includes(r) ? "bg-brand text-onbrand" : "bg-soft text-ink hover:bg-line"}`}>{r}</button>)}</div>}
      <textarea className="field resize-y" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} aria-label="הסבר למשוב" placeholder="הסבר במילים שלך" />
      <div className="flex flex-wrap items-center gap-2"><button className="btn btn-primary !min-h-9" disabled={busy || (!note.trim() && !reasons.length)}>{busy && <Loader2 size={14} className="animate-spin" />}שליחה</button><button type="button" className="btn btn-quiet !min-h-9" onClick={() => setOpen(false)}>סגירה</button></div>
      <p className="text-xs leading-5 text-mute">השאלה והתשובה נשלחות להנהלת האתר יחד עם המשוב, לניתוח ולשיפור עתידי. <Link to="/about" className="font-bold text-brand underline">פרטים</Link></p>
    </form>
  ) : null;
  return { buttons: <FeedbackButtons value={value} busy={busy} onPick={(v) => void pick(v)} />, form };
}
