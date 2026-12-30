import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Ban, Loader2, LogOut } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import { FEATURE_LABELS, untilText, type Feature, type Limit } from "../lib/permit";

/** מסך לחשבון חסום: הסיבה, המועד, ודרך אחת לפנות להנהלה. */
export function BlockedScreen({ limit }: { limit: Limit }) {
  const { logout } = useAuth(), [text, setText] = useState(""), [state, setState] = useState<"" | "busy" | "sent">(""), [error, setError] = useState("");
  const send = async (e: FormEvent) => {
    e.preventDefault(); setState("busy"); setError("");
    try {
      const r = await fetch("/api/contact", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "פנייה אחרת", subject: "ערעור על חסימת החשבון", body: text.trim() }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "הפנייה לא נשלחה");
      setState("sent");
    } catch (err) { setError(err instanceof Error ? err.message : "הפנייה לא נשלחה"); setState(""); }
  };
  return (
    <div className="flex min-h-dvh items-center justify-center p-4" data-testid="blocked">
      <div className="backdrop" aria-hidden="true" />
      <main className="card w-full max-w-lg space-y-5 !p-7">
        <div className="flex items-center gap-3"><Ban size={28} className="shrink-0 text-danger" /><h1 className="font-display text-2xl text-ink">החשבון חסום</h1></div>
        <dl className="space-y-3 text-sm"><div><dt className="text-mute">הסיבה</dt><dd className="mt-0.5 text-base leading-7 text-ink">{limit.reason || "לא צוינה"}</dd></div><div><dt className="text-mute">תוקף</dt><dd className="mt-0.5 text-ink">{untilText(limit.until)}</dd></div></dl>
        {state === "sent" ? <p role="status" className="rounded-lg bg-soft p-3 text-sm leading-6 text-ink">הפנייה נשלחה להנהלת האתר.</p> : (
          <form onSubmit={send} className="space-y-3 border-t border-line pt-4">
            <label className="label" htmlFor="appeal">פנייה להנהלת האתר</label>
            <textarea id="appeal" className="field resize-y" rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <button className="btn btn-primary" disabled={state === "busy" || text.trim().length < 3}>{state === "busy" && <Loader2 size={15} className="animate-spin" />}שליחה</button>
          </form>)}
        <button className="btn btn-quiet" onClick={() => void logout().catch(() => undefined)}><LogOut size={16} />התנתקות</button>
        <p className="text-xs leading-5 text-mute">ההקלטות והפרויקטים שלך נשמרו בדפדפן ולא נמחקו.</p>
      </main>
    </div>
  );
}
/** במקום עמוד שהפעולה בו מוגבלת. */
export const RestrictedPage = ({ feature, limit }: { feature: Feature; limit: Limit }) => (
  <div className="flex flex-1 items-center justify-center py-10"><section className="card w-full max-w-lg space-y-3 !p-7" data-testid="restricted">
    <div className="flex items-center gap-3"><Ban size={24} className="shrink-0 text-danger" /><h1 className="text-xl font-bold text-ink">{FEATURE_LABELS[feature]}: הגישה מוגבלת בחשבון שלך</h1></div>
    <p className="leading-7 text-ink">הסיבה: {limit.reason || "לא צוינה"}</p><p className="text-sm text-mute">תוקף: {untilText(limit.until)}</p>
    <Link to="/contact" className="btn btn-outline">פנייה להנהלת האתר</Link>
  </section></div>
);
