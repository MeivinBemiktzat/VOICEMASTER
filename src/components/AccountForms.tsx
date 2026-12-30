import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2, LogOut } from "lucide-react";
import { useAuth, type Account, type AuthError, type Details } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { GoogleButton } from "./Google";
import { Section } from "../pages/settings/parts";

const FIELDS: Array<{ key: keyof Details; label: string; type: string; auto: string; max: number; ltr?: boolean }> = [
  { key: "fullName", label: "שם מלא", type: "text", auto: "name", max: 60 }, { key: "email", label: "דואר אלקטרוני", type: "email", auto: "email", max: 120, ltr: true },
  { key: "phone", label: "טלפון", type: "tel", auto: "tel", max: 24, ltr: true }, { key: "organization", label: "ארגון או עסק", type: "text", auto: "organization", max: 80 },
];
const message = (error: unknown) => (error instanceof Error ? error.message : "הפעולה לא הושלמה");

function Secret({ id, label, value, onChange, auto }: { id: string; label: string; value: string; onChange: (v: string) => void; auto: string }) {
  const [shown, setShown] = useState(false);
  return <div><label className="label" htmlFor={id}>{label}</label><div className="relative"><input id={id} type={shown ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={auto} maxLength={200} dir="ltr" className="field !pe-11" /><button type="button" className="btn-icon absolute end-1 top-1/2 !size-8 -translate-y-1/2" onClick={() => setShown((s) => !s)} aria-label={shown ? "הסתרת הסיסמה" : "הצגת הסיסמה"}>{shown ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></div>;
}

/** פרטים אישיים, סיסמה ומכשירים מחוברים. שם המשתמש קבוע. */
export default function AccountForms() {
  const { account, saveDetails, changePassword, endOtherSessions, user } = useAuth(), toast = useToast();
  const [data, setData] = useState<Account | null>(null), [error, setError] = useState(""), [form, setForm] = useState<Details>({}), [busy, setBusy] = useState(""), [current, setCurrent] = useState(""), [next, setNext] = useState(""), [again, setAgain] = useState(""), [passError, setPassError] = useState(""), [reauth, setReauth] = useState(false);
  const load = useCallback(() => account().then((d) => { setData(d); setForm(d.details ?? {}); setError(""); }, (e) => setError(message(e))), [account]);
  useEffect(() => { void load(); }, [load, user?.userId]);
  if (error) return <Section title="פרטים אישיים"><p role="alert" className="text-sm text-danger">{error}</p><button className="btn btn-quiet mt-3" onClick={() => void load()}>ניסיון נוסף</button></Section>;
  if (!data) return <div className="card flex justify-center py-8"><Loader2 className="animate-spin text-brand" /></div>;
  const details = async (e: FormEvent) => {
    e.preventDefault(); setBusy("details");
    try { setForm(await saveDetails(form)); toast("הפרטים נשמרו", "success"); } catch (err) { toast(message(err)); } finally { setBusy(""); }
  };
  const password = async (e: FormEvent) => {
    e.preventDefault(); setPassError("");
    if (next.length < 8) return setPassError("הסיסמה החדשה חייבת להכיל לפחות 8 תווים.");
    if (next !== again) return setPassError("שתי הסיסמאות החדשות אינן זהות.");
    setBusy("password");
    try {
      const first = !data.hasPassword;
      await changePassword(current, next);
      setCurrent(""); setNext(""); setAgain(""); toast(first ? "הסיסמה נקבעה. אפשר להתחבר גם איתה" : "הסיסמה הוחלפה. שאר המכשירים נותקו", "success"); void load();
    } catch (err) { if ((err as AuthError).data?.code === "REAUTH") setReauth(true); setPassError(message(err)); } finally { setBusy(""); }
  };
  const devices = async () => {
    if (!window.confirm("לנתק את החשבון מכל שאר המכשירים והדפדפנים?")) return;
    setBusy("devices");
    try { await endOtherSessions(); toast("שאר המכשירים נותקו", "success"); } catch (err) { toast(message(err)); } finally { setBusy(""); }
  };
  const mustLogin = !data.hasPassword && (reauth || !data.fresh);
  return (
    <>
      <Section title="פרטים אישיים" text="כל השדות רשות. הפרטים גלויים לך ולהנהלת האתר בלבד. שם המשתמש קבוע ואי אפשר לשנות אותו.">
        <form onSubmit={details} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><label className="label" htmlFor="acc-name">שם משתמש</label><input id="acc-name" className="field opacity-70" value={user?.username ?? ""} readOnly disabled /></div>
          {FIELDS.map((f) => <div key={f.key}><label className="label" htmlFor={`acc-${f.key}`}>{f.label}</label><input id={`acc-${f.key}`} type={f.type} autoComplete={f.auto} maxLength={f.max} dir={f.ltr ? "ltr" : undefined} className="field" value={form[f.key] ?? ""} onChange={(e) => setForm((v) => ({ ...v, [f.key]: e.target.value }))} /></div>)}
          <div className="sm:col-span-2"><button className="btn btn-primary" disabled={busy === "details"}>{busy === "details" && <Loader2 size={15} className="animate-spin" />}שמירת הפרטים</button></div>
        </form>
      </Section>
      <Section title={data.hasPassword ? "החלפת סיסמה" : "קביעת סיסמה"} secret text={data.hasPassword ? "אחרי ההחלפה שאר המכשירים מתנתקים." : "החשבון מחובר עם Google בלבד. אפשר לקבוע גם סיסמה, ואז להתחבר בשתי הדרכים."}>
        {mustLogin ? <div className="space-y-3"><p className="text-sm leading-6 text-ink">כדי לקבוע סיסמה יש להתחבר מחדש עם Google. זה מוודא שהחשבון שלך.</p><GoogleButton purpose="login" from="/settings/account" label="התחברות מחדש עם Google" /></div> : (
          <form onSubmit={password} className="grid gap-4 sm:grid-cols-2">
            <input type="text" autoComplete="username" value={user?.username ?? ""} readOnly hidden />
            {data.hasPassword && <div className="sm:col-span-2 sm:max-w-[calc(50%-0.5rem)]"><Secret id="pass-now" label="הסיסמה הנוכחית" value={current} onChange={setCurrent} auto="current-password" /></div>}
            <Secret id="pass-new" label="סיסמה חדשה, לפחות 8 תווים" value={next} onChange={setNext} auto="new-password" />
            <Secret id="pass-again" label="הסיסמה החדשה שוב" value={again} onChange={setAgain} auto="new-password" />
            {passError && <p role="alert" className="text-sm text-danger sm:col-span-2">{passError}</p>}
            <div className="sm:col-span-2"><button className="btn btn-primary" disabled={busy === "password" || !next || !again || (data.hasPassword && !current)}>{busy === "password" && <Loader2 size={15} className="animate-spin" />}{data.hasPassword ? "החלפת הסיסמה" : "קביעת הסיסמה"}</button></div>
          </form>)}
      </Section>
      <Section title="מכשירים מחוברים" text="אם התחברתם במחשב משותף ושכחתם להתנתק, אפשר לנתק מכאן את כל השאר."><button className="btn btn-outline" disabled={busy === "devices"} onClick={() => void devices()}><LogOut size={16} />ניתוק שאר המכשירים</button></Section>
    </>
  );
}
