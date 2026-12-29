import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Loader2, Podcast, Search } from "lucide-react";
import { Empty, formatTime } from "./ui";
import { downloadBlob } from "../lib/studio/exporter";

interface Record_ { id: string; userId: string; createdAt: number; duration: number; provider: "gemini" | "elevenlabs"; characters: number; title?: string; model?: string; voices?: string[]; style?: string; turns?: number; cost?: number }
type Person = { userId: string; username: string };
const PROVIDER = { gemini: "Gemini", elevenlabs: "ElevenLabs" }, PAGE = 40, DAY = 86_400_000;
const num = (v: number) => Math.round(v).toLocaleString("he-IL"), usd = (v: number) => `$${v.toFixed(v && v < 1 ? 3 : 2)}`, long = (s: number) => (s >= 3600 ? `${(s / 3600).toFixed(1)} שעות` : formatTime(s));
const when = (at: number) => new Date(at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });
/** תא בקובץ CSV. תו מוביל של נוסחה מנוטרל, כי הכותרות נכתבות בידי משתמשים. */
export const csvCell = (value: unknown) => { const v = String(value ?? ""); return `"${(/^[=+\-@\t]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`; };

export default function AdminPodcasts({ people, load, styles }: { people: Person[]; load: (path: string) => Promise<any>; styles: Array<{ value: string; label: string }> }) {
  const [data, setData] = useState<Record_[] | null>(null), [total, setTotal] = useState(0), [error, setError] = useState(""), [search, setSearch] = useState(""), [provider, setProvider] = useState("all"), [days, setDays] = useState(0), [who, setWho] = useState("all"), [shown, setShown] = useState(PAGE);
  const refresh = useCallback(async () => { setError(""); try { const d = await load("/api/admin?view=podcasts"); setData(d.podcasts); setTotal(d.total); } catch (e) { setError(e instanceof Error ? e.message : "הנתונים לא נטענו"); } }, [load]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => setShown(PAGE), [search, provider, days, who]);
  const names = useMemo(() => new Map(people.map((p) => [p.userId, p.username])), [people]), name = (id: string) => names.get(id) ?? "משתמש שנמחק", styleOf = (value?: string) => styles.find((s) => s.value === value)?.label ?? value ?? "";
  const rows = useMemo(() => { const query = search.trim().toLowerCase(), since = days ? Date.now() - days * DAY : 0; return (data ?? []).filter((p) => p.createdAt >= since && (provider === "all" || p.provider === provider) && (who === "all" || p.userId === who) && (!query || `${p.title ?? ""} ${names.get(p.userId) ?? ""} ${p.model ?? ""}`.toLowerCase().includes(query))); }, [data, search, provider, days, who, names]);
  if (error && !data) return <p role="alert" className="card text-sm text-danger">{error} <button className="font-bold underline" onClick={() => void refresh()}>ניסיון חוזר</button></p>;
  if (!data) return <div className="py-16 text-center"><Loader2 className="mx-auto animate-spin text-brand" /></div>;
  if (!data.length) return <Empty icon={Podcast} title="עוד לא נרשמו פודקאסטים" text="כל פודקאסט שמשתמש מחובר מפיק נרשם כאן מיד. פודקאסטים קודמים נרשמים כשהמשתמש שהפיק אותם נכנס לאתר באותו דפדפן." />;
  const sum = (pick: (p: Record_) => number) => rows.reduce((n, p) => n + pick(p), 0), seconds = sum((p) => p.duration), creators = [...new Set(data.map((p) => p.userId))].sort((a, b) => name(a).localeCompare(name(b), "he"));
  const tiles: Array<[string, string, string]> = [["פודקאסטים", num(rows.length), `${num(rows.filter((p) => p.createdAt >= Date.now() - 7 * DAY).length)} בשבוע האחרון`], ["יוצרים", num(new Set(rows.map((p) => p.userId)).size), "משתמשים שונים"], ["אורך כולל", long(seconds), rows.length ? `${formatTime(seconds / rows.length)} בממוצע` : ""], ["תווים", num(sum((p) => p.characters)), `עלות משוערת ${usd(sum((p) => p.cost ?? 0))}`]];
  const exportCsv = () => {
    const lines = [["כותרת", "משתמש", "תאריך", "אורך בשניות", "ספק", "מודל", "קולות", "סגנון", "חילופי דיבור", "תווים", "עלות משוערת בדולר"], ...rows.map((p) => [p.title, name(p.userId), new Date(p.createdAt).toISOString(), p.duration, PROVIDER[p.provider], p.model, p.voices?.join(" / "), styleOf(p.style), p.turns, p.characters, p.cost?.toFixed(4)])];
    downloadBlob(new Blob(["\ufeff" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }), "podcasts.csv");
  };
  return (
    <section className="space-y-4" data-testid="admin-podcasts">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs"><Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-mute" /><input type="search" className="field !ps-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="כותרת, משתמש או מודל" aria-label="חיפוש פודקאסט" /></div>
        <select className="field !w-auto" value={who} onChange={(e) => setWho(e.target.value)} aria-label="משתמש"><option value="all">כל המשתמשים</option>{creators.map((id) => <option key={id} value={id}>{name(id)}</option>)}</select>
        <select className="field !w-auto" value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="ספק הקריינות"><option value="all">כל הספקים</option><option value="gemini">Gemini</option><option value="elevenlabs">ElevenLabs</option></select>
        <select className="field !w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="תקופה"><option value={0}>כל התקופה</option><option value={7}>7 ימים</option><option value={30}>30 יום</option><option value={90}>90 יום</option></select>
        <button className="btn btn-outline" disabled={!rows.length} onClick={exportCsv}><Download size={16} />קובץ CSV</button>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <dl className="card grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">{tiles.map(([label, value, note]) => <div key={label}><dt className="text-xs font-bold text-mute">{label}</dt><dd className="mt-1 text-2xl font-bold tabular-nums text-ink">{value}</dd><dd className="text-xs text-mute">{note}</dd></div>)}</dl>
      <div className="card scroll-thin overflow-x-auto !p-0">
        <table className="w-full min-w-[58rem] text-sm">
          <thead><tr>{["פודקאסט", "משתמש", "תאריך", "אורך", "ספק ומודל", "קולות וסגנון", "תווים", "עלות משוערת"].map((h) => <th key={h} className="whitespace-nowrap border-b border-line px-3 py-2.5 text-start text-xs font-bold text-mute">{h}</th>)}</tr></thead>
          <tbody>{rows.slice(0, shown).map((p) => (
            <tr key={`${p.userId}${p.id}`} className="border-b border-line align-top last:border-0 hover:bg-soft/50">
              <td className="max-w-64 px-3 py-2.5"><div className="truncate font-bold text-ink" title={p.title}>{p.title ?? <span className="font-medium text-mute">בלי כותרת</span>}</div>{p.turns ? <div className="text-xs text-mute">{num(p.turns)} חילופי דיבור</div> : null}</td>
              <td className="max-w-40 truncate px-3 py-2.5 text-ink">{name(p.userId)}</td>
              <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink">{when(p.createdAt)}</td>
              <td className="px-3 py-2.5 tabular-nums text-ink">{p.duration ? long(p.duration) : <span className="text-mute">אין נתון</span>}</td>
              <td className="px-3 py-2.5 text-ink">{PROVIDER[p.provider]}{p.model && <div className="text-xs text-mute"><bdi>{p.model}</bdi></div>}</td>
              <td className="px-3 py-2.5 text-ink">{p.voices?.length ? <bdi>{p.voices.join(" / ")}</bdi> : <span className="text-mute">אין נתון</span>}{p.style && <div className="text-xs text-mute">{styleOf(p.style)}</div>}</td>
              <td className="px-3 py-2.5 tabular-nums text-ink">{num(p.characters)}</td>
              <td className="px-3 py-2.5 tabular-nums text-ink">{p.cost ? usd(p.cost) : <span className="text-mute">אין נתון</span>}</td>
            </tr>))}</tbody>
        </table>
        {!rows.length && <p className="px-4 py-10 text-center text-sm text-mute">אין פודקאסטים שמתאימים לסינון.</p>}
      </div>
      {rows.length > shown && <button className="btn btn-outline" onClick={() => setShown((n) => n + PAGE)}>עוד פודקאסטים ({num(rows.length - shown)})</button>}
      {total > data.length && <p className="text-xs text-mute">מוצגים {num(data.length)} האחרונים מתוך {num(total)}.</p>}
      <p className="text-xs leading-5 text-mute">התסריט וההקלטה עצמה נשארים בדפדפן של היוצר. העלות מחושבת לפי המחירון של Gemini, וב-ElevenLabs היא תלויה בתוכנית של המשתמש. מי שכיבה את שיתוף הנתונים מופיע בלי כותרת, מודל, קולות ועלות.</p>
    </section>
  );
}
