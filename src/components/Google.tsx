import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { KeyRound } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useToast } from "../lib/ToastContext";
import { cancelKey, dismissChoice, issueKey, useKeyIssue } from "../lib/googleKeys";
import { Working } from "./ui";

let config: Promise<boolean> | null = null;
/** הכפתורים מופיעים רק כשהוגדר חיבור ל-Google בשרת. */
function useGoogleEnabled() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let on = true;
    config ??= fetch("/api/google?action=config").then(async (r) => { if (!r.ok) throw new Error(); return (await r.json()).enabled === true; });
    config.then((v) => { if (on) setEnabled(v); }, () => { config = null; });
    return () => { on = false; };
  }, []);
  return enabled;
}
const start = (purpose: string, from = "/") => window.location.assign(`/api/google?action=start&purpose=${purpose}&from=${encodeURIComponent(from)}`);

const Logo = () => (
  <svg viewBox="0 0 48 48" className="size-[18px] shrink-0" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" /><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" /><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24s.92 7.54 2.56 10.78l7.97-6.19z" /><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>
);

export function GoogleButton({ purpose, from, label, className = "", after }: { purpose: "login" | "link"; from?: string; label: string; className?: string; after?: ReactNode }) {
  if (!useGoogleEnabled()) return null;
  return <><button type="button" className={`btn btn-outline ${className}`} onClick={() => start(purpose, from)}><Logo />{label}</button>{after}</>;
}

function useKeySaver() {
  const { addKey } = useAppStore(), toast = useToast();
  return (key: string, works: boolean) => { addKey(key); if (works) toast("המפתח מוכן ונשמר בדפדפן", "success"); else toast("המפתח נוצר ונשמר, אבל Google עוד לא הפעילה אותו. נסו להשתמש בו בעוד כמה דקות."); };
}
/** הנפקת מפתח Gemini בחשבון Google של המשתמש. */
export function GoogleKey() {
  const enabled = useGoogleEnabled(), { running, label, error, choose } = useKeyIssue(), save = useKeySaver(), [project, setProject] = useState("");
  if (!enabled && !running) return null;
  return (
    <div className="mt-3" data-guide="settings.google">
      {running ? <Working onCancel={cancelKey} label={label} /> : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button className="btn btn-outline" onClick={() => start("keys")}><KeyRound size={16} />הנפקת מפתח עם Google</button>
          <p className="min-w-0 flex-1 basis-64 text-xs leading-5 text-mute">Google תבקש הרשאה לחשבון Google Cloud שלכם, כדי ליצור בו פרויקט ומפתח ל-Gemini בלבד. ההרשאה מתבטלת מיד בסיום, והמפתח נשמר רק בדפדפן הזה.</p>
        </div>
      )}
      {choose && !running && (
        <div role="alertdialog" aria-label="בחירת פרויקט" className="mt-3 rounded-lg border border-line bg-soft p-3.5">
          <p className="text-sm leading-6 text-ink">{choose.reason === "quota" ? "Google לא מאפשרת ליצור פרויקט נוסף, כי חשבון Google הזה הגיע למספר הפרויקטים המרבי." : "אין בחשבון Google הזה הרשאה ליצור פרויקט חדש."} אפשר ליצור את המפתח בפרויקט קיים. שום דבר אחר בפרויקט לא ישתנה.</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <select className="field !w-auto min-w-0 flex-1" aria-label="פרויקט קיים" value={project || choose.projects[0].id} onChange={(e) => setProject(e.target.value)}>{choose.projects.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.id}){p.gemini ? " · מ-AI Studio, מומלץ" : ""}</option>)}</select>
            <button className="btn btn-primary" onClick={() => void issueKey(save, choose.projects.some((p) => p.id === project) ? project : choose.projects[0].id)}>יצירת המפתח בפרויקט הזה</button>
            <button className="btn btn-quiet" onClick={dismissChoice}>ביטול</button>
          </div>
          <p className="mt-2 text-xs leading-5 text-mute">אפשר גם <a className="font-bold text-brand underline" href="https://console.cloud.google.com/cloud-resource-manager" target="_blank" rel="noreferrer">למחוק פרויקטים ישנים</a>. Google מפנה את המקום אחרי כ-30 יום.</p>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm leading-6 text-danger">{error.text}{error.link && <> <a href={error.link.url} target="_blank" rel="noreferrer" className="font-bold underline">{error.link.label}</a></>}</p>}
    </div>
  );
}

const RESULTS: Record<string, [string, "success"?]> = {
  ok: ["התחברתם עם Google", "success"], linked: ["החשבון חובר ל-Google", "success"], cancelled: ["ההתחברות עם Google בוטלה"], expired: ["ההתחברות עם Google פגה. נסו שוב."],
  failed: ["ההתחברות עם Google לא הצליחה. נסו שוב."], storage: ["שרת החשבונות אינו זמין כרגע, ולכן לא ניתן להתחבר."], linked_elsewhere: ["חשבון Google הזה כבר מחובר למשתמש אחר באתר."],
  scope: ["כדי להנפיק מפתח צריך לסמן במסך של Google את ההרשאה ל-Google Cloud."], not_configured: ["ההתחברות עם Google עדיין לא הוגדרה באתר."],
};
/** מציג את התוצאה שאיתה Google החזיר את המשתמש, ומנקה אותה מהכתובת. */
export function useGoogleResult() {
  const { search, pathname } = useLocation(), navigate = useNavigate(), toast = useToast(), save = useKeySaver();
  const result = new URLSearchParams(search).get("google");
  useEffect(() => {
    if (!result) return;
    navigate(pathname, { replace: true });
    if (result === "keys") void issueKey(save);
    else if (Object.hasOwn(RESULTS, result)) toast(...RESULTS[result]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);
}
