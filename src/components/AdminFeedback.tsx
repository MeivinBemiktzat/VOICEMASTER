import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Loader2, ThumbsDown, ThumbsUp } from "lucide-react";
import { csvCell } from "./AdminPodcasts";
import { downloadBlob } from "../lib/studio/exporter";
import { FEEDBACK_REASONS } from "../lib/feedback";

interface Item { id: string; userId: string; value: "up" | "down"; reasons?: string[]; note?: string; question?: string; answer?: string; tools?: string[]; model?: string; at: number }
const PAGE = 20, when = (t: number) => new Date(t).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" }), pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "אין נתונים");
function Bars({ title, rows }: { title: string; rows: Array<[string, number, string?]> }) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return <section className="card min-w-0"><h3 className="mb-3 font-bold text-ink">{title}</h3>{rows.length ? <ul className="space-y-2.5">{rows.map(([name, n, note]) => <li key={name}><div className="flex items-baseline gap-2 text-sm text-ink"><span className="min-w-0 flex-1 truncate" dir="auto">{name}</span>{note && <span className="text-xs text-mute">{note}</span>}<b className="tabular-nums">{n}</b></div><div className="mt-1 h-2 rounded bg-soft"><div className="h-full rounded bg-brand" style={{ width: `${(n / max) * 100}%` }} /></div></li>)}</ul> : <p className="text-sm text-mute">אין נתונים.</p>}</section>;
}

/** משובים על תשובות הסוכן: תמונת מצב, סיבות, והתשובות עצמן לקריאה ולייצוא. */
export default function AdminFeedback({ people, load }: { people: Array<{ userId: string; username: string }>; load: (path: string) => Promise<any> }) {
  const [items, setItems] = useState<Item[] | null>(null), [total, setTotal] = useState(0), [error, setError] = useState(""), [value, setValue] = useState<"all" | "up" | "down">("down"), [reason, setReason] = useState(""), [query, setQuery] = useState(""), [days, setDays] = useState(0), [shown, setShown] = useState(PAGE);
  const refresh = useCallback(() => load("/api/admin?view=feedback").then((d) => { setItems(d.items); setTotal(d.total); setError(""); }, (e) => setError(e instanceof Error ? e.message : "הנתונים לא נטענו")), [load]);
  useEffect(() => { void refresh(); }, [refresh]);
  const names = useMemo(() => new Map(people.map((p) => [p.userId, p.username])), [people]);
  const inTime = useMemo(() => (items ?? []).filter((i) => !days || i.at > Date.now() - days * 86_400_000), [items, days]);
  const rows = useMemo(() => { const q = query.trim().toLowerCase(); return inTime.filter((i) => (value === "all" || i.value === value) && (!reason || i.reasons?.includes(reason)) && (!q || `${i.note ?? ""} ${i.question ?? ""} ${i.answer ?? ""} ${names.get(i.userId) ?? ""}`.toLowerCase().includes(q))); }, [inTime, value, reason, query, names]);
  if (error) return <p role="alert" className="card text-sm text-danger">{error}</p>;
  if (!items) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-brand" /></div>;
  const up = inTime.filter((i) => i.value === "up").length, down = inTime.length - up;
  const count = (pick: (i: Item) => string[]) => { const all = new Map<string, [number, number]>(); for (const i of inTime) for (const k of new Set(pick(i))) { const c = all.get(k) ?? [0, 0]; c[0]++; if (i.value === "down") c[1]++; all.set(k, c); } return [...all].sort((a, b) => b[1][1] - a[1][1] || b[1][0] - a[1][0]).slice(0, 8).map(([k, [n, bad]]): [string, number, string] => [k, n, `${bad} שליליים`]); };
  const csv = () => downloadBlob(new Blob(["\ufeff" + [["תאריך", "משתמש", "משוב", "סיבות", "הסבר", "שאלה", "תשובה", "כלים", "מודל"], ...rows.map((i) => [new Date(i.at).toISOString(), names.get(i.userId) ?? i.userId, i.value === "up" ? "חיובי" : "שלילי", (i.reasons ?? []).join(" | "), i.note ?? "", i.question ?? "", i.answer ?? "", (i.tools ?? []).join(" | "), i.model ?? ""])].map((r) => r.map((c) => csvCell(String(c))).join(",")).join("\r\n")], { type: "text/csv" }), "voicemaster-feedback.csv");
  return (
    <section className="space-y-5" data-testid="admin-feedback">
      <div className="flex flex-wrap items-center gap-3">
        <div className="segmented" role="group" aria-label="תקופה">{([[0, "הכול"], [7, "שבוע"], [30, "חודש"]] as const).map(([d, l]) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{l}</button>)}</div>
        <button className="btn btn-outline ms-auto" disabled={!rows.length} onClick={csv}><Download size={16} />ייצוא ל-CSV</button>
      </div>
      <dl className="card grid grid-cols-2 gap-4 sm:grid-cols-4">{([["משובים", inTime.length], ["חיוביים", up], ["שליליים", down], ["שביעות רצון", pct(up, inTime.length)]] as const).map(([l, v]) => <div key={l}><dt className="text-xs text-mute">{l}</dt><dd className="mt-0.5 text-2xl font-bold tabular-nums text-ink">{v}</dd></div>)}</dl>
      <div className="grid gap-5 lg:grid-cols-3"><Bars title="הסיבות למשוב שלילי" rows={FEEDBACK_REASONS.map((r): [string, number] => [r, inTime.filter((i) => i.reasons?.includes(r)).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])} /><Bars title="לפי פעולה של הסוכן" rows={count((i) => i.tools ?? ["תשובה בלבד"])} /><Bars title="לפי מודל" rows={count((i) => [i.model ?? "לא ידוע"])} /></div>
      <div className="flex flex-wrap gap-3">
        <div className="segmented" role="group" aria-label="סוג המשוב">{([["down", `שליליים (${down})`], ["up", `חיוביים (${up})`], ["all", "הכול"]] as const).map(([id, l]) => <button key={id} aria-pressed={value === id} onClick={() => { setValue(id); setShown(PAGE); }}>{l}</button>)}</div>
        <select className="field !w-auto" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="סיבה"><option value="">כל הסיבות</option>{FEEDBACK_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
        <input type="search" className="field min-w-48 flex-1" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="חיפוש במשובים" aria-label="חיפוש במשובים" />
      </div>
      {rows.length ? <ul className="space-y-3">{rows.slice(0, shown).map((i) => (
        <li key={i.userId + i.id} className="card">
          <div className="flex flex-wrap items-center gap-2 text-sm">{i.value === "up" ? <ThumbsUp size={16} className="text-ok" aria-label="חיובי" /> : <ThumbsDown size={16} className="text-danger" aria-label="שלילי" />}<b className="text-ink">{names.get(i.userId) ?? "משתמש שנמחק"}</b><span className="text-xs text-mute">{when(i.at)}{i.model && <> · <span dir="ltr">{i.model}</span></>}</span>{i.reasons?.map((r) => <span key={r} className="rounded-md bg-soft px-2 py-0.5 text-xs text-ink">{r}</span>)}</div>
          {i.note && <p className="mt-2 whitespace-pre-wrap leading-7 text-ink">{i.note}</p>}
          {(i.question || i.answer) && <details className="mt-2 text-sm"><summary className="cursor-pointer font-bold text-brand">השאלה והתשובה</summary><div className="mt-2 space-y-2 leading-6 text-ink">{i.question && <p className="whitespace-pre-wrap rounded-lg bg-soft p-3">{i.question}</p>}{i.answer && <p className="whitespace-pre-wrap rounded-lg border border-line p-3">{i.answer}</p>}{i.tools && <p className="text-xs text-mute">פעולות: <span dir="ltr">{i.tools.join(", ")}</span></p>}</div></details>}
        </li>))}</ul> : <p className="card text-sm text-mute">אין משובים מתאימים.</p>}
      {rows.length > shown && <button className="btn btn-outline" onClick={() => setShown((n) => n + PAGE)}>עוד משובים ({rows.length - shown})</button>}
      <p className="text-xs leading-5 text-mute">{total > items.length ? `מוצגים ${items.length} המשובים האחרונים מתוך ${total}. ` : ""}המשוב נאסף לניתוח ולשיפור עתידי של ההנחיות והכלים. הוא אינו משנה את המודל עצמו.</p>
    </section>
  );
}
