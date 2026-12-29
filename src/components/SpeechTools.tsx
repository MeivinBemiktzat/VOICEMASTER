import { useEffect, useMemo, useState, useSyncExternalStore, type RefObject } from "react";
import { Link } from "react-router-dom";
import { Drama, Info, TriangleAlert } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { DIRECTIONS, listDirections, RESET_NAME } from "../lib/audio/directions";
import { supportsTags } from "../lib/elevenlabs";
import { hasSpeechKey, planSpeech, PROVIDERS, quotaNotice, speechModel, type Plan, type QuotaNotice, type SpeechProvider } from "../lib/speech";
import { notify } from "../lib/notify";
import { onUsage, quotaDay, usageVersion } from "../lib/usage";
import { Menu, formatTime } from "./ui";

/** בחירת ספק הקריינות. משותף לקריינות ולפודקאסט. */
export function ProviderSwitch({ value, onChange }: { value: SpeechProvider; onChange: (provider: SpeechProvider) => void }) {
  const { apiOpts } = useAppStore(), missing = !hasSpeechKey(value, apiOpts), label = PROVIDERS.find((p) => p.value === value)!.label;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div className="segmented" role="group" aria-label="ספק הקריינות">{PROVIDERS.map((p) => <button key={p.value} type="button" aria-pressed={value === p.value} onClick={() => onChange(p.value)}>{p.label}</button>)}</div>
      <span className="text-xs text-mute">{missing ? <>חסר מפתח {label}. <Link to="/settings/keys" className="font-bold text-brand underline">הוספה</Link></> : <Link to="/settings/models" className="hover:underline" dir="ltr">{speechModel(value)}</Link>}</span>
    </div>
  );
}

const GROUPS = ["הגשה", "רגש", "צליל", "הפסקה"] as const;
/** מוסיף הנחיה קולית במקום הסמן, ומראה אילו הנחיות זוהו בטקסט. */
export function DirectionsBar({ text, onChange, field, provider }: { text: string; onChange: (text: string) => void; field: RefObject<HTMLTextAreaElement>; provider: SpeechProvider }) {
  const found = useMemo(() => listDirections(text), [text]), free = [...new Set(found.filter((d) => !d.known).map((d) => d.name))], tuned = provider === "elevenlabs" && !supportsTags(speechModel(provider));
  const insert = (name: string) => {
    const el = field.current, from = el?.selectionStart ?? text.length, to = el?.selectionEnd ?? from, before = text.slice(0, from), tag = `${before && !/\s$/.test(before) ? " " : ""}[${name}] `;
    onChange(before + tag + text.slice(to).replace(/^ /, ""));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + tag.length, from + tag.length); });
  };
  return (
    <>
      <Menu className="scroll-thin max-h-80 w-72 overflow-y-auto" button={(p) => <button type="button" {...p} className="btn btn-quiet !min-h-9 !px-3 !py-1.5 text-xs"><Drama size={14} />הנחיה קולית</button>}>
        <p className="px-3 py-1.5 text-xs leading-5 text-mute">ההנחיה חלה על הטקסט שאחריה, עד ההנחיה הבאה. היא אינה מוקראת. אפשר גם לכתוב הנחיה חופשית בסוגריים מרובעים.</p>
        {GROUPS.map((g) => (
          <div key={g} className="px-2 pb-2"><p className="px-1 py-1 text-xs font-bold text-mute">{g}</p>
            <div className="flex flex-wrap gap-1">{[...DIRECTIONS.filter((d) => d.group === g).map((d) => d.names[0]), ...(g === "הגשה" ? [RESET_NAME] : [])].map((name) => <button key={name} type="button" data-close className="rounded-md bg-soft px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-line" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(name)}>{name}</button>)}</div>
          </div>
        ))}
      </Menu>
      {found.length > 0 && <span className="text-xs text-mute" data-testid="directions">{found.length === 1 ? "הנחיה אחת" : `${found.length} הנחיות`}{free.length > 0 && `, מהן חופשיות: ${free.slice(0, 3).join(", ")}`}{tuned && ". המודל הזה מתאים את הקול להנחיה בקירוב"}</span>}
    </>
  );
}

const span = (ms: number) => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? `${s} שנ׳` : formatTime(s) + " דק׳"; };
/** אורך, זמן יצירה ועלות משוערים, ואזהרה לפני שהמכסה נגמרת. */
export function SpeechForecast({ text, provider, onNotice }: { text: string; provider: SpeechProvider; onNotice?: (notice: QuotaNotice | null) => void }) {
  const { apiOpts } = useAppStore(), version = useSyncExternalStore(onUsage, usageVersion), [settled, setSettled] = useState(text), [notice, setNotice] = useState<QuotaNotice | null>(null);
  useEffect(() => { const timer = setTimeout(() => setSettled(text), 250); return () => clearTimeout(timer); }, [text]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plan: Plan | null = useMemo(() => (settled.trim() ? planSpeech(provider, settled) : null), [settled, provider, version]);
  useEffect(() => {
    let on = true;
    quotaNotice(provider, { requests: plan?.requests ?? 0, letters: plan?.letters ?? 0, chars: settled.length }, apiOpts).then((n) => {
      if (!on) return;
      setNotice(n); onNotice?.(n);
      if (n) notify({ type: "quota", title: n.level === "low" ? "המכסה עומדת להסתיים" : "אין מספיק מכסה להפקה", body: n.text, href: "/settings/usage", key: `quota:${provider}:${n.level}:${quotaDay()}` });
    }, () => { if (on) setNotice(null); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, provider, apiOpts]);
  return (
    <div className="space-y-2" data-testid="forecast">
      {plan && plan.letters > 0 && <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs tabular-nums text-mute"><Info size={14} /><span>אורך משוער: <b className="text-ink">{span(plan.seconds * 1000)}</b></span><span>זמן יצירה: <b className="text-ink">כ-{span(plan.ms)}</b></span>{plan.cost !== undefined && plan.cost >= 0.0005 && <span title="לפי מחירון Google, במפתח בתשלום. במכסה החינמית אין חיוב.">עלות במפתח בתשלום: <b className="text-ink" dir="ltr">${plan.cost.toFixed(plan.cost < 0.1 ? 3 : 2)}</b></span>}</p>}
      {notice && <p role="status" className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm leading-6 ${notice.level === "blocked" ? "border-danger/50 text-danger" : "border-sun text-ink"}`}><TriangleAlert size={16} className="mt-1 shrink-0" />{notice.text}</p>}
    </div>
  );
}
