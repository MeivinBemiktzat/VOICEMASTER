import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Loader2, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import AdminStats from "../components/AdminStats";
import RichEditor from "../components/RichEditor";
import { Empty, PageHeader } from "../components/ui";

type AdminUser = { userId: string; username: string; role: "user" | "admin"; createdAt: string; google?: boolean };
type Contact = { id: string; username: string; type: string; subject: string; body: string; rating?: number; createdAt: string; adminReply?: string; repliedAt?: string };
type Stats = { users?: number; voiceoversCreated?: number; voiceoversToday?: number; totalCharacters?: number };

async function request(path: string, method = "GET", body?: unknown) {
  const response = await fetch(path, { method, credentials: "same-origin", ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(response.status === 403 ? "אין לך גישה לממשק הניהול" : data.error || "הפעולה לא הושלמה");
  return data;
}
const when = (value: string) => new Date(value).toLocaleString("he-IL", { dateStyle: "medium", timeStyle: "short" });

export default function Admin() {
  const { user, loading } = useAuth(), toast = useToast();
  const [users, setUsers] = useState<AdminUser[]>([]), [contacts, setContacts] = useState<Contact[]>([]), [stats, setStats] = useState<Stats>({}), [ready, setReady] = useState(false);
  const [replies, setReplies] = useState<Record<string, string>>({}), [busy, setBusy] = useState<string | null>(null), [title, setTitle] = useState(""), [body, setBody] = useState("");
  const [params, setParams] = useSearchParams(), tab = params.get("tab") ?? "usage", [search, setSearch] = useState(""), waiting = contacts.filter((c) => !c.adminReply).length;
  const admin = user?.role === "admin";

  const act = useCallback(async (key: string, task: () => Promise<void>) => {
    setBusy(key);
    try { await task(); } catch (error) { toast(error instanceof Error ? error.message : "שגיאה"); } finally { setBusy(null); }
  }, [toast]);
  const load = useCallback(() => act("load", async () => {
    try { const [main, inbox] = await Promise.all([request("/api/admin"), request("/api/contact")]); setUsers(main.users || []); setStats(main.stats || {}); setContacts(inbox.contacts || []); }
    finally { setReady(true); }
  }), [act]);
  useEffect(() => { if (!loading && admin) void load(); }, [loading, admin, load]);

  const publish = (e: FormEvent) => { e.preventDefault(); if (!title.trim() || !body.trim()) return toast("הזינו כותרת ותוכן"); void act("publish", async () => { await request("/api/updates", "POST", { title: title.trim(), body: body.trim() }); setTitle(""); setBody(""); toast("העדכון פורסם", "success"); }); };
  const setRole = (u: AdminUser, role: "user" | "admin") => act(u.userId, async () => { await request("/api/admin", "PATCH", { userId: u.userId, role }); setUsers((v) => v.map((x) => (x.userId === u.userId ? { ...x, role } : x))); toast("ההרשאה עודכנה", "success"); });
  const removeContact = (x: Contact) => { if (window.confirm("למחוק את הפנייה?")) void act(x.id, async () => { await request("/api/contact", "DELETE", { id: x.id }); setContacts((v) => v.filter((y) => y.id !== x.id)); }); };
  const reply = (x: Contact, text: string) => act(x.id, async () => { const d = await request("/api/contact", "PATCH", { id: x.id, reply: text }); setContacts((v) => v.map((y) => (y.id === x.id ? d.contact : y))); toast("התשובה נשמרה", "success"); });

  if (loading || (admin && !ready)) return <div className="flex justify-center py-24"><Loader2 className="animate-spin text-brand" /></div>;
  if (!admin) return <Empty icon={ShieldCheck} title="אין לך גישה לממשק הניהול" text="העמוד זמין למנהלי האתר בלבד." />;
  const figures: Array<[string, number]> = [["משתמשים", stats.users ?? users.length], ["הפקות", stats.voiceoversCreated ?? 0], ["הפקות היום", stats.voiceoversToday ?? 0], ["תווים", stats.totalCharacters ?? 0]];
  return (
    <>
      <PageHeader title="ממשק ניהול" actions={<button onClick={() => void load()} disabled={busy === "load"} className="btn btn-outline"><RefreshCw size={16} className={busy === "load" ? "animate-spin" : ""} />רענון</button>} />
      <dl className="card mb-6 grid grid-cols-2 gap-y-5 sm:grid-cols-4">{figures.map(([label, value]) => <div key={label}><dt className="text-xs font-bold text-mute">{label}</dt><dd className="mt-1 text-2xl font-bold tabular-nums text-ink">{Number(value).toLocaleString("he-IL")}</dd></div>)}</dl>
      <div className="segmented scroll-thin mb-6 max-w-full overflow-x-auto" role="tablist" aria-label="ממשק הניהול">{[["usage", "נתונים"], ["users", "משתמשים"], ["contacts", waiting ? `פניות (${waiting})` : "פניות"], ["updates", "עדכונים"]].map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} aria-pressed={tab === id} className="whitespace-nowrap" onClick={() => setParams({ tab: id }, { replace: true })}>{label}</button>)}</div>
      {tab === "usage" && <AdminStats people={users} load={request} />}
        {tab === "updates" && <section className="max-w-3xl">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-bold text-ink">פרסום עדכון</h2><Link to="/updates" className="text-sm font-bold text-brand hover:underline">לעמוד העדכונים</Link></div>
          <form onSubmit={publish} className="card space-y-3"><input value={title} onChange={(e) => setTitle(e.target.value)} className="field" placeholder="כותרת" aria-label="כותרת העדכון" /><RichEditor value={body} onChange={setBody} placeholder="תוכן העדכון" /><button className="btn btn-primary" disabled={busy === "publish"}>{busy === "publish" ? "מפרסם" : "פרסום"}</button></form>
        </section>}
        {tab === "users" && <section>
          <input type="search" className="field mb-3 max-w-sm" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="חיפוש משתמש" aria-label="חיפוש משתמש" />
          <ul className="card divide-y divide-line !p-0">{users.filter((u) => u.username.toLowerCase().includes(search.trim().toLowerCase())).map((u) => (
            <li key={u.userId} className="flex items-center gap-3 px-4 py-3"><span className="min-w-0 flex-1 truncate font-bold text-ink">{u.username}</span><span className="hidden text-xs text-mute sm:inline">{u.google ? "מחובר ל-Google · " : ""}{u.createdAt ? `נרשם ב-${new Date(u.createdAt).toLocaleDateString("he-IL")}` : ""}</span>
              <select value={u.role} disabled={busy === u.userId || u.userId === user!.userId} onChange={(e) => void setRole(u, e.target.value as "user" | "admin")} className="field !w-auto !py-1.5" aria-label={`הרשאה של ${u.username}`}><option value="user">משתמש</option><option value="admin">מנהל</option></select>
            </li>))}</ul>
        </section>}
        {tab === "contacts" && <section className="max-w-3xl">
          <h2 className="mb-3 font-bold text-ink">פניות מהאתר</h2>
          {!contacts.length ? <p className="card text-sm text-mute">אין פניות.</p> : <div className="space-y-3">{contacts.map((x) => {
            const text = replies[x.id] ?? x.adminReply ?? "";
            return (
              <article key={x.id} className="card">
                <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><b className="text-ink">{x.type}{x.subject && ` · ${x.subject}`}</b><p className="text-xs text-mute">{x.username} · {when(x.createdAt)}{x.rating ? ` · דירוג ${x.rating} מתוך 5` : ""}</p></div><button onClick={() => removeContact(x)} className="btn-icon hover:!text-danger" title="מחיקה" aria-label="מחיקת הפנייה"><Trash2 size={16} /></button></div>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-ink">{x.body}</p>
                <label className="label mt-3" htmlFor={`reply-${x.id}`}>{x.adminReply ? `התשובה שנשלחה${x.repliedAt ? ` · ${when(x.repliedAt)}` : ""}` : "תשובה"}</label>
                <textarea id={`reply-${x.id}`} value={text} onChange={(e) => setReplies((v) => ({ ...v, [x.id]: e.target.value }))} rows={3} className="field resize-y" />
                <button disabled={busy === x.id || !text.trim() || text === x.adminReply} onClick={() => void reply(x, text)} className="btn btn-quiet mt-2">{busy === x.id ? "שומר" : "שמירת תשובה"}</button>
              </article>
            );
          })}</div>}
        </section>}
    </>
  );
}
