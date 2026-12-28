import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { GoogleButton } from "../components/Google";

export default function AuthPage({ mode = "login" }: { mode?: "login" | "register" }) {
  const auth = useAuth(), toast = useToast(), navigate = useNavigate(), location = useLocation();
  const [register, setRegister] = useState(mode === "register"), [username, setUsername] = useState(""), [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const from = (location.state as { from?: string } | null)?.from || "/";
  useEffect(() => { setRegister(mode === "register"); }, [mode]);
  useEffect(() => { if (auth.user && !auth.unavailable && !busy) navigate(from, { replace: true }); }, [auth.user, auth.unavailable, busy, from, navigate]);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      await (register ? auth.register : auth.login)(username.trim(), password);
      toast(register ? "החשבון נוצר" : "התחברתם בהצלחה", "success"); navigate(from, { replace: true });
    } catch (err) { setError(err instanceof Error ? err.message : "שגיאה"); }
    finally { setBusy(false); }
  };
  return (
    <section className="mx-auto max-w-sm py-8">
      <h1 className="font-display text-3xl text-ink">{register ? "יצירת חשבון" : "התחברות"}</h1>
      <p className="mt-2 text-sm leading-6 text-mute">{register ? "החשבון מאפשר להפיק קריינות ולהגיב לעדכונים." : "הזינו את פרטי החשבון שלכם."}</p>
      <GoogleButton purpose="login" from={from} label={register ? "הרשמה עם Google" : "התחברות עם Google"} className="mt-6 w-full" after={<p className="mt-4 text-center text-xs text-mute">או עם שם משתמש וסיסמה</p>} />
      <form onSubmit={submit} className="card mt-4 space-y-4">
        <div><label className="label" htmlFor="username">שם משתמש</label><input id="username" required minLength={3} autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} className="field" /></div>
        <div><label className="label" htmlFor="password">סיסמה</label><input id="password" required minLength={6} type="password" autoComplete={register ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} className="field" />{register && <p className="mt-1.5 text-xs text-mute">לפחות 6 תווים</p>}</div>
        {error && <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm leading-6 text-danger">{error}</p>}
        <button disabled={busy} className="btn btn-primary w-full">{busy && <Loader2 size={16} className="animate-spin" />}{register ? "יצירת חשבון" : "התחברות"}</button>
      </form>
      <button onClick={() => { setRegister(!register); setError(""); }} className="mt-4 w-full py-2 text-center text-sm font-bold text-brand hover:underline">{register ? "כבר יש לי חשבון" : "אין לי חשבון, להרשמה"}</button>
    </section>
  );
}
