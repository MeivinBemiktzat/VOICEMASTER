import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Send, Star } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { PageHeader } from "../components/ui";

const TYPES = ["משוב", "הצעה לפיתוח", "דיווח על תקלה", "שאלה", "פנייה אחרת"];
type Request = { id: string; type: string; subject: string; body: string; createdAt: string; adminReply?: string; repliedAt?: string };
const when = (value: string) => new Date(value).toLocaleString("he-IL", { dateStyle: "medium", timeStyle: "short" });

export default function Contact() {
  const { user } = useAuth(), toast = useToast();
  const [type, setType] = useState(TYPES[0]), [rating, setRating] = useState(0), [subject, setSubject] = useState(""), [body, setBody] = useState("");
  const [sending, setSending] = useState(false), [requests, setRequests] = useState<Request[]>([]);
  const load = useCallback(async () => {
    if (!user) return setRequests([]);
    try { const r = await fetch("/api/contact", { credentials: "same-origin" }); if (r.ok) setRequests((await r.json()).contacts || []); } catch { /* הרשימה אינה חיונית לשליחה */ }
  }, [user]);
  useEffect(() => { void load(); }, [load]);
  const send = async (e: FormEvent) => {
    e.preventDefault(); setSending(true);
    try {
      const r = await fetch("/api/contact", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, rating: type === "משוב" && rating ? rating : undefined, subject, body }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "לא ניתן לשלוח את הפנייה");
      setSubject(""); setBody(""); setRating(0); toast("הפנייה נשלחה", "success"); await load();
    } catch (err) { toast(err instanceof Error ? err.message : "שגיאה"); }
    finally { setSending(false); }
  };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="יצירת קשר" text="משוב, הצעה או תקלה. התשובה תופיע בעמוד הזה." />
      {!user ? <p className="card leading-7 text-ink">כדי לשלוח פנייה ולקבל תשובה יש <Link to="/login" state={{ from: "/contact" }} className="font-bold text-brand underline">להתחבר לחשבון</Link>.</p> : (
        <form onSubmit={send} className="card space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="label" htmlFor="type">סוג הפנייה</label><select id="type" value={type} onChange={(e) => setType(e.target.value)} className="field">{TYPES.map((x) => <option key={x}>{x}</option>)}</select></div>
            <div><label className="label" htmlFor="subject">נושא (לא חובה)</label><input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="field" /></div>
          </div>
          {type === "משוב" && <div role="group" aria-label="דירוג האתר" className="flex items-center gap-1"><span className="me-2 text-xs font-bold text-mute">דירוג</span>{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} onClick={() => setRating(n)} aria-pressed={rating === n} aria-label={`${n} מתוך 5`} className="p-1"><Star size={24} className={n <= rating ? "fill-sun text-sun" : "text-mute"} /></button>)}</div>}
          <div><label className="label" htmlFor="body">תוכן</label><textarea id="body" required value={body} onChange={(e) => setBody(e.target.value)} rows={7} className="field resize-y !leading-7" /></div>
          <button disabled={sending} className="btn btn-primary"><Send size={16} />{sending ? "שולח" : "שליחת פנייה"}</button>
        </form>
      )}
      {requests.length > 0 && (
        <section className="mt-8"><h2 className="mb-3 font-bold text-ink">הפניות שלי</h2>
          <div className="space-y-3">{requests.map((x) => (
            <article key={x.id} className="card">
              <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-ink">{x.type}{x.subject && ` · ${x.subject}`}</b><span className="text-xs text-mute">{when(x.createdAt)}</span></div>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-ink">{x.body}</p>
              {x.adminReply ? <div className="mt-3 rounded-lg bg-soft p-3"><b className="text-sm text-brand">תשובת המנהל{x.repliedAt && ` · ${when(x.repliedAt)}`}</b><p className="mt-1 whitespace-pre-wrap text-sm leading-7 text-ink">{x.adminReply}</p></div> : <p className="mt-2 text-xs text-mute">ממתינה לתשובה</p>}
            </article>))}
          </div>
        </section>
      )}
    </div>
  );
}
