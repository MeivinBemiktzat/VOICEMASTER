import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Crown, Search } from "lucide-react";

export type Role = "user" | "admin";
export interface AdminUser { userId: string; username: string; role: Role; createdAt: string; google?: boolean; founder?: boolean; avatarUrl?: string }
export interface RoleChange { at: string; by: string; user: string; from: Role; to: Role }
interface Activity { last: number; n: number }
type SortKey = "username" | "role" | "createdAt" | "last" | "n" | "podcasts";

const ROLES: Record<Role, string> = { admin: "מנהל", user: "משתמש רגיל" }, PAGE = 50;
const day = (value?: string | number) => { const d = value ? new Date(value) : null; return d && !Number.isNaN(+d) ? d.toLocaleDateString("he-IL") : "אין נתון"; };

/** ניהול משתמשים והרשאות. ההרשאה עצמה נבדקת בשרת בכל בקשה; כאן רק מציגים ומבקשים שינוי. */
export default function AdminUsers({ users, me, audit, busy, setRole, load }: { users: AdminUser[]; me: string; audit: RoleChange[]; busy: string | null; setRole: (user: AdminUser, role: Role) => Promise<void>; load: (path: string) => Promise<any> }) {
  const [search, setSearch] = useState(""), [filter, setFilter] = useState<Role | "all">("all"), [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: "createdAt", down: true }), [shown, setShown] = useState(PAGE), [pending, setPending] = useState<{ user: AdminUser; role: Role } | null>(null);
  const [activity, setActivity] = useState<Record<string, Activity> | null>(null), [podcasts, setPodcasts] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    let active = true;
    void load("/api/admin?view=usage&days=90").then((d) => { if (active) setActivity(Object.fromEntries(d.users.map((u: any) => [u.userId, { last: u.last, n: u.n }]))); }).catch(() => undefined);
    void load("/api/admin?view=podcasts").then((d) => { if (!active) return; const count: Record<string, number> = {}; for (const p of d.podcasts) count[p.userId] = (count[p.userId] ?? 0) + 1; setPodcasts(count); }).catch(() => undefined);
    return () => { active = false; };
  }, [load]);
  useEffect(() => { if (!pending) return; const close = (e: KeyboardEvent) => { if (e.key === "Escape") setPending(null); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [pending]);

  const rows = useMemo(() => {
    const value = (u: AdminUser): string | number => (sort.key === "last" || sort.key === "n" ? activity?.[u.userId]?.[sort.key] ?? 0 : sort.key === "podcasts" ? podcasts?.[u.userId] ?? 0 : sort.key === "createdAt" ? Date.parse(u.createdAt) || 0 : u[sort.key]);
    const query = search.trim().toLowerCase();
    return users.filter((u) => (filter === "all" || u.role === filter) && u.username.toLowerCase().includes(query))
      .sort((a, b) => { const x = value(a), y = value(b); return (typeof x === "string" ? x.localeCompare(String(y), "he") : x - Number(y)) * (sort.down ? -1 : 1); });
  }, [users, search, filter, sort, activity, podcasts]);
  const admins = users.filter((u) => u.role === "admin").length;
  const head = (key: SortKey, label: string) => (
    <th className="whitespace-nowrap border-b border-line px-3 py-2.5 text-start text-xs font-bold text-mute" aria-sort={sort.key === key ? (sort.down ? "descending" : "ascending") : "none"}>
      <button className="inline-flex items-center gap-1 hover:text-ink" onClick={() => setSort((s) => ({ key, down: s.key === key ? !s.down : key !== "username" }))}>{label}{sort.key === key && (sort.down ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}</button>
    </th>
  );
  return (
    <section data-testid="admin-users">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative min-w-52 flex-1 sm:max-w-xs"><Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-mute" /><input type="search" className="field !ps-9" value={search} onChange={(e) => { setSearch(e.target.value); setShown(PAGE); }} placeholder="חיפוש משתמש" aria-label="חיפוש משתמש" /></div>
        <div className="segmented" role="group" aria-label="סינון לפי הרשאה">{([["all", `הכול (${users.length})`], ["admin", `מנהלים (${admins})`], ["user", `רגילים (${users.length - admins})`]] as const).map(([id, label]) => <button key={id} aria-pressed={filter === id} onClick={() => { setFilter(id); setShown(PAGE); }}>{label}</button>)}</div>
      </div>
      <p className="mb-3 text-sm leading-6 text-mute">משתמש חדש מקבל תמיד הרשאה רגילה. מנהל רואה את כל הנתונים, הפניות והמשתמשים, ויכול לפרסם עדכונים ולשנות הרשאות.</p>
      <div className="card scroll-thin overflow-x-auto !p-0">
        <table className="w-full min-w-[46rem] text-sm">
          <thead><tr>{head("username", "משתמש")}{head("role", "הרשאה")}{head("createdAt", "הצטרפות")}{head("last", "פעילות אחרונה")}{head("n", "פעולות ב-90 יום")}{head("podcasts", "פודקאסטים")}</tr></thead>
          <tbody>{rows.slice(0, shown).map((u) => {
            const self = u.userId === me, fixed = self || (u.founder && u.role === "admin"), used = activity?.[u.userId];
            return (
              <tr key={u.userId} className="border-b border-line last:border-0 hover:bg-soft/50" data-user={u.username}>
                <td className="px-3 py-2.5"><div className="flex items-center gap-2.5"><span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand/15 text-xs font-bold text-brand">{u.avatarUrl ? <img src={u.avatarUrl} alt="" loading="lazy" className="size-full object-cover" /> : u.username.slice(0, 1)}</span><div className="min-w-0"><div className="flex items-center gap-1.5 font-bold text-ink"><span className="max-w-48 truncate">{u.username}</span>{self && <span className="text-xs font-medium text-mute">(החשבון שלך)</span>}</div><div className="text-xs text-mute">{u.google ? "כניסה עם Google" : "שם וסיסמה"}</div></div></div></td>
                <td className="px-3 py-2.5">{fixed
                  ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-brand/15 px-2.5 py-1 text-xs font-bold text-brand" title={self ? "אי אפשר לשנות את ההרשאה של החשבון הנוכחי" : "מנהל ראשי של האתר, הרשאה קבועה"}>{u.founder && <Crown size={13} />}{u.founder ? "מנהל ראשי" : ROLES[u.role]}</span>
                  : <select value={u.role} disabled={busy === u.userId} onChange={(e) => setPending({ user: u, role: e.target.value as Role })} className="field !w-auto !py-1.5" aria-label={`הרשאה של ${u.username}`}><option value="user">משתמש רגיל</option><option value="admin">מנהל</option></select>}</td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink">{day(u.createdAt)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink">{!activity ? "" : used ? day(used.last) : <span className="text-mute">אין נתון</span>}</td>
                <td className="px-3 py-2.5 tabular-nums text-ink">{activity ? (used?.n ?? 0).toLocaleString("he-IL") : ""}</td>
                <td className="px-3 py-2.5 tabular-nums text-ink">{podcasts ? (podcasts[u.userId] ?? 0).toLocaleString("he-IL") : ""}</td>
              </tr>
            );
          })}</tbody>
        </table>
        {!rows.length && <p className="px-4 py-10 text-center text-sm text-mute">לא נמצאו משתמשים מתאימים.</p>}
      </div>
      {rows.length > shown && <button className="btn btn-outline mt-3" onClick={() => setShown((n) => n + PAGE)}>עוד משתמשים ({rows.length - shown})</button>}
      <details className="card mt-5"><summary className="cursor-pointer font-bold text-ink">יומן שינויי הרשאות ({audit.length})</summary>
        {audit.length ? <ul className="mt-3 divide-y divide-line text-sm">{audit.map((a, i) => <li key={i} className="flex flex-wrap gap-x-3 py-2 text-ink"><span className="min-w-0 flex-1">{a.by} שינה את ההרשאה של <b>{a.user}</b> מ{ROLES[a.from]} ל{ROLES[a.to]}</span><span className="text-mute">{new Date(a.at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}</span></li>)}</ul> : <p className="mt-3 text-sm text-mute">עוד לא נרשמו שינויים.</p>}
      </details>
      {pending && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" onClick={() => setPending(null)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="role-title" className="card w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <h2 id="role-title" className="text-lg font-bold text-ink">{pending.role === "admin" ? `להפוך את ${pending.user.username} למנהל?` : `להסיר את הרשאת הניהול של ${pending.user.username}?`}</h2>
            <p className="mt-2 text-sm leading-6 text-mute">{pending.role === "admin" ? "מנהל רואה את נתוני כל המשתמשים ואת הפניות, ויכול לשנות הרשאות של אחרים. תנו הרשאה רק למי שאתם סומכים עליו." : "החשבון, ההקלטות והנתונים נשארים. רק הגישה לממשק הניהול נסגרת, מיד."}</p>
            <div className="mt-5 flex gap-2"><button autoFocus className="btn btn-primary" onClick={() => { const { user, role } = pending; setPending(null); void setRole(user, role); }}>אישור השינוי</button><button className="btn btn-quiet" onClick={() => setPending(null)}>ביטול</button></div>
          </div>
        </div>
      )}
    </section>
  );
}
