import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { useAppStore } from "../../lib/AppStore";
import { useToast } from "../../lib/ToastContext";
import { errorMessage } from "../../lib/useAiAction";
import { getSelectedTtsModel } from "../../lib/gemini";
import { elevenPlan, type ElevenPlan } from "../../lib/elevenlabs";
import { clearSpeechCache, reusesSpeech, setReusesSpeech, speechCacheSize } from "../../lib/speechCache";
import { getBudget, localUsage, onUsage, quotaResetIn, quotaState, setBudget, setSharesUsage, sharesUsage, usageVersion, usedToday } from "../../lib/usage";
import { formatTime } from "../../components/ui";
import { Section, Toggle } from "./parts";

const Meter = ({ used, limit, label }: { used: number; limit: number; label: string }) => { const share = Math.min(1, used / limit); return <div><div className="h-2 overflow-hidden rounded-full bg-line" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used}><div className={`h-full rounded-full ${share >= 1 ? "bg-danger" : share >= 0.8 ? "bg-sun" : "bg-brand"}`} style={{ width: `${Math.max(1, share * 100)}%` }} /></div></div>; };
const Fact = ({ label, value }: { label: string; value: string }) => <div><dt className="text-xs text-mute">{label}</dt><dd className="mt-0.5 text-lg font-bold tabular-nums text-ink" dir="auto">{value}</dd></div>;

export default function UsageSettings() {
  useSyncExternalStore(onUsage, usageVersion);
  const { apiOpts } = useAppStore(), toast = useToast(), model = getSelectedTtsModel(), keys = [apiOpts.currentApiKey, ...apiOpts.savedApiKeys].filter(Boolean), quota = quotaState(model, keys), used = usedToday(model, keys), month = localUsage();
  const [budget, changeBudget] = useState(() => String(getBudget() || "")), [plan, setPlan] = useState<ElevenPlan | null>(null), [planError, setPlanError] = useState(""), [cache, setCache] = useState({ count: 0, bytes: 0 }), [reuse, setReuse] = useState(reusesSpeech), [share, setShare] = useState(sharesUsage);
  useEffect(() => { void speechCacheSize().then(setCache); }, []);
  useEffect(() => { setPlan(null); setPlanError(""); if (apiOpts.elevenKey) elevenPlan(apiOpts, 0).then(setPlan, (e) => setPlanError(errorMessage(e))); }, [apiOpts]);
  const hours = Math.round(quotaResetIn() / 3_600_000), n = (v: number) => v.toLocaleString("he-IL");
  return (
    <>
      <Section title="מכסת הקריינות ב-Gemini" guide="settings.usage" text={<>Google אינה מפרסמת למפתח כמה בקשות נותרו. המערכת סופרת כאן את הבקשות, ולומדת את המכסה כש-Google מדווחת עליה. את המכסה המדויקת רואים <a className="font-bold text-brand underline" href="https://aistudio.google.com/rate-limit" target="_blank" rel="noreferrer">ב-AI Studio</a>, ואם תזינו אותה תקבלו אזהרה לפני שהיא נגמרת.</>}>
        <p className="mb-2 text-sm text-ink"><b className="tabular-nums">{n(used)}</b> בקשות היום{quota && <> מתוך <b className="tabular-nums">{n(quota.limit)}</b></>} <span className="text-mute" dir="ltr">({model})</span></p>
        {quota && <Meter used={quota.used} limit={quota.limit} label="ניצול המכסה היומית" />}
        <p className="mt-2 text-xs text-mute">המכסה מתחדשת בעוד כ-{hours || 1} שעות.</p>
        <label className="mt-4 flex flex-wrap items-center gap-3 text-sm text-ink"><span className="font-bold">מכסה יומית למפתח</span><input type="number" min={0} className="field !w-32" placeholder="לא ידוע" value={budget} onChange={(e) => { changeBudget(e.target.value); setBudget(Number(e.target.value)); }} aria-label="מכסה יומית למפתח, בבקשות" /><span className="text-mute">בקשות</span></label>
      </Section>
      {apiOpts.elevenKey && <Section title="קרדיטים ב-ElevenLabs">{plan ? <><p className="mb-2 text-sm text-ink">נותרו <b className="tabular-nums">{n(plan.remaining)}</b> מתוך <b className="tabular-nums">{n(plan.limit)}</b>{plan.tier && <span className="text-mute" dir="ltr"> ({plan.tier})</span>}</p>{plan.limit > 0 && <Meter used={plan.used} limit={plan.limit} label="ניצול הקרדיטים" />}{plan.resetsAt && <p className="mt-2 text-xs text-mute">מתחדש ב-{new Date(plan.resetsAt).toLocaleDateString("he-IL")}</p>}</> : <p className={`text-sm ${planError ? "text-danger" : "text-mute"}`}>{planError || "טוען"}</p>}</Section>}
      <Section title="החודש, בדפדפן הזה" text="העלות מחושבת לפי מחירון Google למפתח בתשלום. במכסה החינמית אין חיוב.">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4"><Fact label="פעולות AI" value={n(month.events)} /><Fact label="אודיו" value={`${formatTime(month.seconds)} דק׳`} /><Fact label="עלות משוערת" value={`$${month.cost.toFixed(2)}`} /><Fact label="נחסכו" value={n(month.cached)} /></dl>
      </Section>
      <Section title="חיסכון">
        <Toggle label="שימוש חוזר בקטעים שכבר הופקו" hint="כשמתקנים מילה בטקסט ארוך, רק הקטע שהשתנה נשלח שוב. האיכות זהה." checked={reuse} onChange={(v) => { setReuse(v); setReusesSpeech(v); }} />
        <div className="flex flex-wrap items-center gap-3 text-sm text-mute"><span className="tabular-nums">{n(cache.count)} קטעים, {(cache.bytes / 1e6).toFixed(1)} מ״ב</span><button className="btn btn-quiet !min-h-9" disabled={!cache.count} onClick={() => void clearSpeechCache().then(speechCacheSize).then((c) => { setCache(c); toast("הקטעים השמורים נמחקו. הספרייה לא השתנתה", "success"); })}>ניקוי</button></div>
      </Section>
      <Section title="פרטיות">
        <Toggle label="שיתוף נתוני שימוש עם הנהלת האתר" hint="רק למשתמשים מחוברים: סוג הפעולה, המודל, האורך, הזמן והעלות, ובפודקאסט גם הכותרת, הקולות והסגנון. הטקסטים, ההקלטות והמפתחות לא נשלחים. כשהשיתוף כבוי נרשמים בפודקאסט רק התאריך, האורך, הספק ומספר התווים." checked={share} onChange={(v) => { setShare(v); setSharesUsage(v); }} />
        <p className="text-xs text-mute">עוד על מה נשמר ואיפה, <Link to="/about" className="font-bold text-brand underline">בעמוד האודות</Link>.</p>
      </Section>
    </>
  );
}
