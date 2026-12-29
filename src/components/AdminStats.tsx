import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, TableProperties } from "lucide-react";
import { formatTime } from "./ui";
import { PUBLIC } from "../lib/seo";

interface Row { key: string; n: number; errors: number; cost: number; seconds: number; chars: number; tokensIn: number; tokensOut: number; cached: number; p50: number | null; p95: number | null }
interface DayRow { day: string; n: number; errors: number; cost: number; seconds: number; chars: number; users: number; narration: number; podcast: number; agent: number }
interface Report { days: DayRow[]; total: Omit<Row, "key">; kinds: Row[]; models: Row[]; hours: number[]; errors: Array<{ key: string; n: number }>; pages: Array<{ key: string; n: number }>; users: Array<Row & { userId: string; last: number; days: number }> }
type Person = { userId: string; username: string; createdAt: string };

const KIND: Record<string, string> = { narration: "קריינות", podcast: "פודקאסט", text: "כתיבת טקסט", agent: "סוכן", transcribe: "תמלול", music: "מוזיקה", sound: "אפקטים", voice: "עיבוד קול", check: "בדיקת מפתח", page: "צפייה בעמוד", export: "ייצוא", phone: "מערכת טלפונית", app: "תקלת אתר" };
const PROVIDER: Record<string, string> = { gemini: "Gemini", elevenlabs: "ElevenLabs", groq: "Groq", device: "במכשיר" };
const PAGE: Record<string, string> = { "/": "דף הבית", "/agent": "הסוכן", "/editor": "אולפן", "/narration": "קריינות", "/podcast": "פודקאסט", "/music": "מוזיקה", "/tools": "תמלול וכלים", "/phone": "מערכת טלפונית", "/history": "ספרייה", "/updates": "עדכונים", "/contact": "יצירת קשר", "/about": "אודות", "/admin": "ניהול", "/login": "התחברות", "/register": "הרשמה", "/guide/keys": "מדריך מפתחות", ...Object.fromEntries(Object.entries(PUBLIC).filter(([p]) => p.startsWith("/services")).map(([p, m]) => [p, m.name])) };
const ERROR: Record<string, string> = { quota: "נגמרה המכסה", auth: "מפתח לא תקין", nokey: "חסר מפתח", network: "בעיית רשת", server: "הספק אינו זמין", request: "בקשה נדחתה", output: "תוצאה לא תקינה", aborted: "בוטל", crash: "תקלה בעמוד" };
const num = (v: number) => Math.round(v).toLocaleString("he-IL"), usd = (v: number) => `$${v.toFixed(v && v < 1 ? 3 : 2)}`, long = (s: number) => (s >= 3600 ? `${(s / 3600).toFixed(1)} שע׳` : formatTime(s)), wait = (ms: number | null) => (ms === null ? "אין נתונים" : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} שנ׳`), pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "0%");
const dayName = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("he-IL", { day: "numeric", month: "numeric" });
const niceTop = (v: number) => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v)!; };

/** עמודות לפי זמן, סדרה אחת. מצביע או מקלדת מציגים את הערך המדויק. */
function Columns({ items, format, label, every }: { items: Array<{ name: string; value: number }>; format: (v: number) => string; label: string; every: number }) {
  const [at, setAt] = useState<number | null>(null), max = Math.max(format === num ? 2 : 0, niceTop(Math.max(0, ...items.map((i) => i.value)))), active = at === null ? null : items[at];
  return (
    <figure>
      <div className="relative flex h-44 gap-2" dir="ltr">
        <div className="flex w-14 flex-col justify-between pb-5 text-end text-[11px] tabular-nums text-mute" aria-hidden="true">{[max, max / 2, 0].map((v) => <span key={v} className="-my-1.5">{format(v)}</span>)}</div>
        <div className="relative min-w-0 flex-1" onPointerLeave={() => setAt(null)}>
          <div className="absolute inset-x-0 bottom-5 top-0 flex flex-col justify-between" aria-hidden="true">{[0, 1, 2].map((i) => <span key={i} className="border-t border-line" />)}</div>
          <div className="absolute inset-0 flex" role="group" aria-label={label}>
            {items.map((it, i) => (
              <button key={i} type="button" className="group relative flex h-full min-w-0 flex-1 flex-col justify-end focus:outline-none" aria-label={`${it.name}: ${format(it.value)}`} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}>
                <span className="mx-auto flex w-full max-w-6 flex-1 items-end px-px"><span className={`w-full rounded-t ${at === i ? "bg-ink" : "bg-brand"}`} style={{ height: it.value ? `max(2px, ${(it.value / max) * 100}%)` : 0 }} /></span>
                <span className="h-5 overflow-visible whitespace-nowrap pt-1 text-center text-[11px] leading-4 tabular-nums text-mute" aria-hidden="true">{i % every === 0 ? it.name : ""}</span>
              </button>
            ))}
          </div>
          {active && <div dir="rtl" className="pointer-events-none absolute -top-1 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs shadow-lg" style={{ left: `${Math.min(92, Math.max(8, ((at! + 0.5) / items.length) * 100))}%` }}><b className="text-ink">{format(active.value)}</b><span className="ms-1.5 text-mute">{active.name}</span></div>}
        </div>
      </div>
    </figure>
  );
}
/** השוואה בין פריטים: האורך הוא הכמות, והערך כתוב ליד. */
function Bars({ items, format = num }: { items: Array<{ name: string; value: number; note?: string }>; format?: (v: number) => string }) {
  const max = Math.max(1e-9, ...items.map((i) => i.value));
  return items.length ? <ul className="space-y-2.5">{items.map((i) => <li key={i.name}><div className="flex items-baseline gap-2 text-sm"><span className="min-w-0 flex-1 truncate text-ink">{i.name}</span>{i.note && <span className="text-xs text-mute">{i.note}</span>}<b className="tabular-nums text-ink">{format(i.value)}</b></div><div className="mt-1 h-2 rounded bg-soft"><div className="h-full rounded bg-brand" style={{ width: `${Math.max(1, (i.value / max) * 100)}%` }} /></div></li>)}</ul> : <p className="text-sm text-mute">אין נתונים בתקופה הזו.</p>;
}
function Table({ head, rows }: { head: string[]; rows: Array<Array<string | number>> }) {
  return <div className="scroll-thin overflow-x-auto"><table className="w-full text-sm"><thead><tr>{head.map((h) => <th key={h} className="whitespace-nowrap border-b border-line px-2 py-2 text-start text-xs font-bold text-mute">{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className="border-b border-line last:border-0">{r.map((c, n) => <td key={n} className={`px-2 py-2 text-ink ${n ? "whitespace-nowrap tabular-nums" : ""}`}>{c}</td>)}</tr>)}</tbody></table>{!rows.length && <p className="px-2 py-4 text-sm text-mute">אין נתונים בתקופה הזו.</p>}</div>;
}
const Card = ({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) => <section className="card min-w-0"><div className="mb-4 flex flex-wrap items-center gap-2"><h2 className="flex-1 font-bold text-ink">{title}</h2>{action}</div>{children}</section>;

const METRICS: Array<{ id: "n" | "users" | "cost" | "seconds" | "errors" | "narration" | "podcast" | "agent"; label: string; format: (v: number) => string }> = [
  { id: "n", label: "פעולות AI", format: num }, { id: "users", label: "משתמשים פעילים", format: num }, { id: "narration", label: "קריינויות", format: num }, { id: "podcast", label: "פודקאסטים", format: num }, { id: "agent", label: "קריאות סוכן", format: num }, { id: "seconds", label: "שמע שהופק", format: long }, { id: "cost", label: "עלות משוערת", format: usd }, { id: "errors", label: "שגיאות", format: num },
];
const modelName = (key: string) => { const [provider, ...rest] = key.split("|"); return `${rest.join("|")} (${PROVIDER[provider] ?? provider})`; };

export default function AdminStats({ people, load }: { people: Person[]; load: (path: string) => Promise<any> }) {
  const [days, setDays] = useState(30), [data, setData] = useState<Report | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [metric, setMetric] = useState(METRICS[0]), [table, setTable] = useState(false);
  const refresh = useCallback(async () => { setBusy(true); setError(""); try { setData(await load(`/api/admin?view=usage&days=${days}`)); } catch (e) { setError(e instanceof Error ? e.message : "הנתונים לא נטענו"); } finally { setBusy(false); } }, [days, load]);
  useEffect(() => { void refresh(); }, [refresh]);
  const signups = useMemo(() => (data?.days ?? []).map((d) => ({ name: dayName(d.day), value: people.filter((p) => p.createdAt?.slice(0, 10) === d.day).length })), [data, people]);
  const name = (id: string) => people.find((p) => p.userId === id)?.username ?? "משתמש שנמחק", every = days === 7 ? 1 : days === 30 ? 5 : 15;
  const range = <div className="flex items-center gap-3"><div className="segmented" role="group" aria-label="תקופה">{[7, 30, 90].map((d) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d} ימים</button>)}</div>{busy && <Loader2 size={16} className="animate-spin text-brand" />}</div>;
  if (!data) return <div className="space-y-4">{range}{error ? <p role="alert" className="card text-sm text-danger">{error} <button className="font-bold underline" onClick={() => void refresh()}>ניסיון חוזר</button></p> : <div className="py-16 text-center"><Loader2 className="mx-auto animate-spin text-brand" /></div>}</div>;
  const { total: t } = data, tiles: Array<[string, string, string]> = [
    ["פעולות AI", num(t.n), `${num(t.n / days)} ביום בממוצע`], ["משתמשים פעילים", num(data.users.length), `מתוך ${num(people.length)} רשומים`], ["שמע שהופק", long(t.seconds), `${num(t.chars)} תווים`], ["עלות משוערת", usd(t.cost), "במפתחות של המשתמשים"],
    ["שיעור שגיאות", pct(t.errors, t.n), `${num(t.errors)} שגיאות`], ["זמן תגובה חציוני", wait(t.p50), `95% בתוך ${wait(t.p95)}`], ["טוקנים", num(t.tokensIn + t.tokensOut), `${num(t.tokensOut)} בפלט`], ["נחסכו בשימוש חוזר", num(t.cached), "קטעים שלא הופקו שוב"],
  ];
  const detail = (rows: Row[], label: (key: string) => string) => <Table head={["", "פעולות", "שגיאות", "חציון", "95%", "שמע", "טוקנים", "עלות"]} rows={rows.map((r) => [label(r.key), num(r.n), pct(r.errors, r.n), wait(r.p50), wait(r.p95), r.seconds ? long(r.seconds) : "", r.tokensIn + r.tokensOut ? num(r.tokensIn + r.tokensOut) : "", r.cost ? usd(r.cost) : ""])} />;
  return (
    <div className={`space-y-5 transition-opacity ${busy ? "opacity-60" : ""}`} data-testid="admin-stats">
      {range}{error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <dl className="card grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">{tiles.map(([label, value, note]) => <div key={label}><dt className="text-xs font-bold text-mute">{label}</dt><dd className="mt-1 text-2xl font-bold text-ink">{value}</dd><dd className="text-xs text-mute">{note}</dd></div>)}</dl>
      <Card title="פעילות לפי יום" action={<><select className="field !w-auto !py-1.5" aria-label="מדד" value={metric.id} onChange={(e) => setMetric(METRICS.find((m) => m.id === e.target.value)!)}>{METRICS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select><button className="btn-icon" aria-pressed={table} onClick={() => setTable((v) => !v)} title="תצוגת טבלה" aria-label="תצוגת טבלה"><TableProperties size={17} /></button></>}>
        {table ? <Table head={["יום", ...METRICS.map((m) => m.label)]} rows={[...data.days].reverse().map((d) => [dayName(d.day), ...METRICS.map((m) => m.format(d[m.id]))])} /> : <Columns label={metric.label} format={metric.format} every={every} items={data.days.map((d) => ({ name: dayName(d.day), value: d[metric.id] }))} />}
      </Card>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card title="הרשמות חדשות"><Columns label="הרשמות" format={num} every={every} items={signups} /></Card>
        <Card title="פעילות לפי שעה"><Columns label="פעולות לפי שעה" format={num} every={4} items={data.hours.map((value, h) => ({ name: `${h}:00`, value }))} /><p className="mt-2 text-xs text-mute">שעון ישראל, סך כל התקופה.</p></Card>
        <Card title="עלות לפי מודל"><Bars format={usd} items={[...data.models].filter((m) => m.cost > 0).sort((a, b) => b.cost - a.cost).slice(0, 8).map((m) => ({ name: modelName(m.key), value: m.cost, note: `${num(m.n)} פעולות` }))} /></Card>
        <Card title="עמודים נצפים"><Bars items={data.pages.slice(0, 8).map((p) => ({ name: PAGE[p.key] ?? (p.key.startsWith("/settings") ? `הגדרות ${p.key.split("/")[2] ?? ""}` : p.key), value: p.n }))} /></Card>
      </div>
      <Card title="לפי סוג פעולה">{detail(data.kinds, (k) => KIND[k] ?? k)}</Card>
      <Card title="לפי מודל">{detail(data.models, modelName)}</Card>
      <Card title="שגיאות נפוצות"><Table head={["פעולה", "ספק", "סיבה", "כמות"]} rows={data.errors.map((e) => { const [kind, provider, why] = e.key.split("|"); return [KIND[kind] ?? kind, PROVIDER[provider] ?? provider, ERROR[why] ?? why, num(e.n)]; })} /></Card>
      <Card title="המשתמשים הפעילים"><Table head={["משתמש", "פעולות", "שמע", "תווים", "שגיאות", "עלות", "ימים פעילים", "פעילות אחרונה"]} rows={data.users.map((u) => [name(u.userId), num(u.n), long(u.seconds), num(u.chars), num(u.errors), usd(u.cost), num(u.days), u.last ? new Date(u.last).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" }) : ""])} /></Card>
      <p className="text-xs leading-5 text-mute">הנתונים נאספים ממשתמשים מחוברים שלא כיבו את שיתוף נתוני השימוש, ואינם כוללים טקסטים או הקלטות. העלויות הן הערכה לפי מחירון הספקים.</p>
    </div>
  );
}
