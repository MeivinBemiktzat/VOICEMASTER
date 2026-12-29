import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CircleCheck, Copy, ExternalLink, KeyRound, Loader2, Trash2 } from "lucide-react";
import { useAppStore } from "../../lib/AppStore";
import { useToast } from "../../lib/ToastContext";
import { ApiCallError, listModels } from "../../lib/gemini";
import { listElevenVoices } from "../../lib/elevenlabs";
import { checkGroqKey } from "../../lib/transcribe";
import { errorMessage } from "../../lib/useAiAction";
import { GoogleKey } from "../../components/Google";
import { Section } from "./parts";

const mask = (key: string) => (key.length <= 10 ? "••••••" : `${key.slice(0, 6)}…${key.slice(-4)}`);
const external = (href: string, label: string) => <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-brand underline">{label}<ExternalLink size={12} /></a>;

/** שדה להוספת מפתח. המפתח נבדק מול הספק לפני השמירה. */
function KeyField({ name, placeholder, check, save }: { name: string; placeholder: string; check: (key: string) => Promise<unknown>; save: (key: string) => void }) {
  const [value, setValue] = useState(""), [busy, setBusy] = useState(false), toast = useToast();
  const add = async () => {
    const key = value.trim();
    if (!key || busy) return;
    setBusy(true);
    let message = "המפתח נבדק ונשמר";
    try { await check(key); }
    catch (error) {
      const rejected = error instanceof ApiCallError && error.kind === "auth";
      if (!window.confirm(rejected ? `${errorMessage(error)}\n\nמפתח שנוצר ממש עכשיו מתחיל לפעול לפעמים רק אחרי דקה. לשמור אותו בכל זאת?` : `לא ניתן לבדוק את המפתח: ${errorMessage(error)}\n\nלשמור אותו בכל זאת?`)) return setBusy(false);
      message = "המפתח נשמר, אבל עדיין לא אומת";
    }
    save(key); setValue(""); setBusy(false); toast(message, "success");
  };
  return <div className="flex gap-2"><input type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void add()} className="field" dir="ltr" placeholder={placeholder} aria-label={`מפתח ${name} חדש`} /><button onClick={() => void add()} disabled={busy} className="btn btn-primary shrink-0">{busy ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}הוספה</button></div>;
}

export default function KeysSettings() {
  const store = useAppStore(), toast = useToast(), { savedApiKeys, currentApiKey } = store;
  const copy = async (key: string) => { try { await navigator.clipboard.writeText(key); toast("המפתח הועתק", "success"); } catch { toast("לא ניתן להעתיק"); } };
  const single = (key: string, remove: () => void): ReactNode => (
    <div className="flex items-center gap-2 rounded-lg border border-line px-3 py-2"><CircleCheck size={16} className="text-ok" /><span dir="ltr" className="min-w-0 flex-1 truncate text-end font-mono text-sm text-ink">{mask(key)}</span>
      <button onClick={() => void copy(key)} className="btn-icon" title="העתקה" aria-label="העתקת המפתח"><Copy size={15} /></button>
      <button onClick={() => { if (window.confirm("להסיר את המפתח מהדפדפן?")) remove(); }} className="btn-icon hover:!text-danger" title="הסרה" aria-label="הסרת המפתח"><Trash2 size={15} /></button></div>
  );
  return (
    <>
      <p className="text-sm leading-6 text-mute">המפתחות נשמרים בדפדפן הזה בלבד, וכל מפתח נשלח רק לספק שלו. <Link to="/guide/keys" className="font-bold text-brand underline">מדריך ליצירת מפתחות</Link></p>
      <Section title="Gemini" guide="settings.keys" secret text={<>לקריינות, לכתיבה, לסוכן ולתמלול. כשמפתח מגיע למגבלה, המערכת עוברת לבא. {external("https://aistudio.google.com/apikey", "יצירת מפתח")}</>}>
        <KeyField name="Gemini" placeholder="AQ.… / AIza…" check={(key) => listModels({ currentApiKey: key, savedApiKeys: [] })} save={store.addKey} />
        <GoogleKey />
        {savedApiKeys.length > 0 && <ul className="mt-3 divide-y divide-line rounded-lg border border-line">{savedApiKeys.map((key) => (
          <li key={key} className="flex items-center gap-1 px-3 py-1.5">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-1.5"><input type="radio" name="key" checked={key === currentApiKey} onChange={() => store.selectKey(key)} className="accent-brand" /><span dir="ltr" className="truncate font-mono text-sm text-ink">{mask(key)}</span>{key === currentApiKey && <span className="text-xs font-bold text-brand">פעיל</span>}</label>
            <button onClick={() => void copy(key)} className="btn-icon" title="העתקה" aria-label="העתקת המפתח"><Copy size={15} /></button>
            <button onClick={() => { if (window.confirm("להסיר את המפתח מהדפדפן?")) store.removeKey(key); }} className="btn-icon hover:!text-danger" title="הסרה" aria-label="הסרת המפתח"><Trash2 size={15} /></button>
          </li>))}</ul>}
      </Section>
      <Section title="ElevenLabs" secret text={<>לקריינות, לפודקאסט, למוזיקה, לאפקטים, להחלפת קול ולניקוי רעש. {external("https://elevenlabs.io/app/settings/api-keys", "יצירת מפתח")}</>}>
        {store.elevenKey ? single(store.elevenKey, () => { store.setElevenKey(""); if (store.provider === "elevenlabs") store.setProvider("gemini"); }) : <KeyField name="ElevenLabs" placeholder="sk_…" check={(key) => listElevenVoices({ currentApiKey: "", savedApiKeys: [], elevenKey: key })} save={store.setElevenKey} />}
      </Section>
      <Section title="Groq" secret text={<>אפשרות נוספת לתמלול בלבד, מהירה מאוד. {external("https://console.groq.com/keys", "יצירת מפתח")}</>}>
        {store.groqKey ? single(store.groqKey, () => store.setGroqKey("")) : <KeyField name="Groq" placeholder="gsk_…" check={checkGroqKey} save={store.setGroqKey} />}
      </Section>
    </>
  );
}
