import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Copy, KeyRound, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { useDarkMode } from "../hooks/useDarkMode";
import { useAppStore } from "../lib/AppStore";
import { useToast } from "../lib/ToastContext";
import { useAuth } from "../lib/AuthContext";
import { errorMessage } from "../lib/useAiAction";
import { getSelectedTextModel, getSelectedTtsModel, listModels, MODEL_AUDIO, MODEL_TEXT } from "../lib/gemini";
import { PageHeader } from "../components/ui";

type Model = { name: string; displayName: string };
function classify(raw: any[]): { text: Model[]; tts: Model[] } {
  const models = raw.map((m) => ({ name: String(m.name || "").replace(/^models\//, ""), displayName: String(m.displayName || m.name || ""), methods: Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [] }))
    .filter((m) => /^(gemini-|gemma-)/i.test(m.name));
  const id = (m: Model) => `${m.name} ${m.displayName}`;
  const isTts = (m: Model) => /tts|text.?to.?speech|speech.?generation/i.test(id(m));
  const notText = (m: Model) => /nano.?banana|imagen|image|embedding|embed|veo|lyria|music|robot|computer.?use|antigravity|aqa|transcribe|live|audio/i.test(id(m));
  return { tts: models.filter(isTts), text: models.filter((m) => !isTts(m) && !notText(m) && m.methods.includes("generateContent")) };
}
const mask = (key: string) => (key.length <= 10 ? "••••••" : `${key.slice(0, 6)}…${key.slice(-4)}`);
const ACCENTS = [{ name: "blue", label: "כחול", color: "#5b61e8" }, { name: "violet", label: "סגול", color: "#8b5cf6" }, { name: "sun", label: "זהב", color: "#e0a020" }];

export default function Settings() {
  const store = useAppStore(), { isDark, toggle } = useDarkMode(), { user, uploadAvatar } = useAuth(), toast = useToast();
  const [input, setInput] = useState(""), [avatarBusy, setAvatarBusy] = useState(false);
  const [models, setModels] = useState<{ text: Model[]; tts: Model[] }>({ text: [], tts: [] }), [loading, setLoading] = useState(false), [error, setError] = useState("");
  const [textModel, setTextModel] = useState(getSelectedTextModel), [ttsModel, setTtsModel] = useState(getSelectedTtsModel);
  const { apiOpts, savedApiKeys, currentApiKey } = store;

  const load = useCallback(async () => {
    if (!apiOpts.currentApiKey) { setModels({ text: [], tts: [] }); return; }
    setLoading(true); setError("");
    try { setModels(classify(await listModels(apiOpts))); } catch (e) { setError(errorMessage(e)); } finally { setLoading(false); }
  }, [apiOpts]);
  useEffect(() => { void load(); }, [load]);

  const add = () => { if (!input.trim()) return; store.addKey(input); setInput(""); toast("המפתח נשמר", "success"); };
  const copy = async (key: string) => { try { await navigator.clipboard.writeText(key); toast("המפתח הועתק", "success"); } catch { toast("לא ניתן להעתיק"); } };
  const picker = (id: string, label: string, hint: string, list: Model[], value: string, fallback: string, onChange: (value: string) => void) => (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        {[...new Map([...list.map((m) => [m.name, m.displayName] as const), ...(list.some((m) => m.name === value) ? [] : [[value, value] as const]), ...(list.some((m) => m.name === fallback) || value === fallback ? [] : [[fallback, fallback] as const])])]
          .map(([name, title]) => <option key={name} value={name}>{title === name ? name : `${title} · ${name}`}{name === fallback ? " (מומלץ)" : ""}</option>)}
      </select>
      <p className="mt-1.5 text-xs leading-5 text-mute">{hint}</p>
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="הגדרות" />
      <div className="space-y-5">
        <section className="card" aria-labelledby="keys">
          <h2 id="keys" className="font-bold text-ink">מפתחות Gemini</h2>
          <p className="mt-1 text-sm leading-6 text-mute">נשמרים בדפדפן הזה ונשלחים רק ל-Google. כשמפתח מגיע למגבלה, המערכת עוברת לבא. <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="font-bold text-brand underline">יצירת מפתח</a></p>
          <div className="mt-4 flex gap-2"><input type="password" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} className="field" dir="ltr" placeholder="AIza…" aria-label="מפתח Gemini חדש" /><button onClick={add} className="btn btn-primary shrink-0"><KeyRound size={16} />הוספה</button></div>
          {savedApiKeys.length > 0 && <ul className="mt-3 divide-y divide-line rounded-lg border border-line">{savedApiKeys.map((key) => (
            <li key={key} className="flex items-center gap-1 px-3 py-1.5">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-1.5"><input type="radio" name="key" checked={key === currentApiKey} onChange={() => store.selectKey(key)} className="accent-brand" /><span dir="ltr" className="truncate font-mono text-sm text-ink">{mask(key)}</span>{key === currentApiKey && <span className="text-xs font-bold text-brand">פעיל</span>}</label>
              <button onClick={() => void copy(key)} className="btn-icon" title="העתקה" aria-label="העתקת המפתח"><Copy size={15} /></button>
              <button onClick={() => { if (window.confirm("להסיר את המפתח מהדפדפן?")) store.removeKey(key); }} className="btn-icon hover:!text-danger" title="הסרה" aria-label="הסרת המפתח"><Trash2 size={15} /></button>
            </li>))}</ul>}
        </section>
        <section className="card" aria-labelledby="models">
          <div className="mb-4 flex items-center justify-between gap-3"><h2 id="models" className="font-bold text-ink">מודלים</h2><button onClick={() => void load()} disabled={loading || !currentApiKey} className="btn-icon" title="רענון הרשימה" aria-label="רענון הרשימה">{loading ? <Loader2 size={17} className="animate-spin" /> : <RefreshCw size={17} />}</button></div>
          <div className="grid gap-5 sm:grid-cols-2">
            {picker("text-model", "מודל שפה", "משמש לכתיבה, לעריכה ולסוכן האישי. הסוכן צריך מודל שתומך בהפעלת כלים, כמו מודלי Gemini.", models.text, textModel, MODEL_TEXT, (v) => { setTextModel(v); localStorage.setItem("voicemaster_text_model", v); })}
            {picker("tts-model", "מודל קריינות", "מודלי 3.8 הם העדכניים והיציבים ביותר. אם המודל חסום למפתח שלכם, המערכת תעבור לחלופה ותודיע.", models.tts, ttsModel, MODEL_AUDIO, (v) => { setTtsModel(v); localStorage.setItem("voicemaster_tts_model", v); })}
          </div>
          {!currentApiKey && <p className="mt-3 text-sm text-mute">הרשימה המלאה נטענת מ-Google אחרי הוספת מפתח.</p>}
          {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
        </section>
        <section className="card" aria-labelledby="look">
          <h2 id="look" className="mb-4 font-bold text-ink">מראה</h2>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <div className="segmented" role="group" aria-label="מצב תצוגה"><button aria-pressed={isDark} onClick={() => !isDark && toggle()}>כהה</button><button aria-pressed={!isDark} onClick={() => isDark && toggle()}>בהיר</button></div>
            <div className="segmented" role="group" aria-label="צבע הדגשה">{ACCENTS.map((a) => <button key={a.name} aria-pressed={store.accent === a.name} onClick={() => store.setAccent(a.name)} className="flex items-center gap-1.5"><span className="size-3 rounded-full" style={{ background: a.color }} />{a.label}</button>)}</div>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-ink"><input type="checkbox" checked={store.compact} onChange={(e) => store.setCompact(e.target.checked)} className="size-4 accent-brand" />מרווחים קומפקטיים</label>
          </div>
        </section>
        <section className="card" aria-labelledby="account">
          <h2 id="account" className="mb-3 font-bold text-ink">חשבון</h2>
          {user ? (
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand text-xl font-bold text-onbrand">{user.avatarUrl ? <img src={user.avatarUrl} alt="תמונת הפרופיל" className="size-full object-cover" /> : user.username.slice(0, 1)}</span>
              <b className="min-w-0 flex-1 truncate text-ink">{user.username}</b>
              <label className={`btn btn-outline cursor-pointer ${avatarBusy ? "opacity-50" : ""}`}>{avatarBusy ? "מעלה" : "החלפת תמונה"}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={avatarBusy} onChange={async (e) => {
                const file = e.target.files?.[0]; e.target.value = "";
                if (!file) return;
                setAvatarBusy(true);
                try { await uploadAvatar(file); toast("התמונה עודכנה", "success"); } catch (err) { toast(err instanceof Error ? err.message : "לא ניתן לעדכן תמונה"); } finally { setAvatarBusy(false); }
              }} /></label>
            </div>
          ) : <p className="text-sm leading-6 text-mute">אינכם מחוברים. <Link to="/login" state={{ from: "/settings" }} className="font-bold text-brand underline">התחברות או הרשמה</Link></p>}
        </section>
      </div>
    </div>
  );
}
