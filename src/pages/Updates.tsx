import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, ChevronDown, Loader2, MessageCircle, Pencil, Reply, Send, Trash2 } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { formatText } from "../lib/richText";
import RichEditor from "../components/RichEditor";
import { Empty, PageHeader } from "../components/ui";

type Comment = { id: string; userId: string; username: string; body: string; createdAt: string; replyTo?: string };
type Topic = { id: string; title: string; body: string; createdAt: string; updatedAt: string; authorId: string; authorName: string; comments: Comment[] };
const formatDate = (value: string) => new Date(value).toLocaleString("he-IL", { dateStyle: "medium", timeStyle: "short" });

async function request(method: "GET" | "PATCH" | "DELETE", body?: unknown) {
  const response = await fetch("/api/updates", { method, credentials: "same-origin", ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "הפעולה לא הושלמה");
  return data;
}

export default function Updates() {
  const { user } = useAuth(), toast = useToast(), admin = user?.role === "admin";
  const [topics, setTopics] = useState<Topic[] | null>(null), [failed, setFailed] = useState(""), [open, setOpen] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<string>(), [comment, setComment] = useState(""), [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; title: string; body: string } | null>(null);

  const load = useCallback(async () => {
    try { setTopics((await request("GET")).topics || []); setFailed(""); }
    catch (error) { setFailed(error instanceof Error ? error.message : "לא ניתן לטעון את העדכונים"); setTopics((t) => t ?? []); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (task: () => Promise<unknown>) => {
    setBusy(true);
    try { await task(); await load(); return true; } catch (error) { toast(error instanceof Error ? error.message : "שגיאה"); return false; } finally { setBusy(false); }
  };
  const toggle = (id: string) => { setOpen(open === id ? null : id); setReplyTo(undefined); setComment(""); setEditing(null); };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="עדכונים" text="מה חדש באתר, ומה חושבים על זה." />
      {topics === null ? <div className="flex justify-center py-16"><Loader2 className="animate-spin text-brand" /></div>
        : failed ? <Empty icon={Bell} title="העדכונים לא נטענו" text={failed} action={<button className="btn btn-outline" onClick={() => void load()}>ניסיון נוסף</button>} />
        : topics.length === 0 ? <Empty icon={Bell} title="עדיין לא פורסמו עדכונים" /> : (
          <div className="space-y-3">
            {topics.map((topic) => {
              const isOpen = open === topic.id, comments = topic.comments ?? [];
              return (
                <article key={topic.id} className="card !p-0">
                  <button className="flex w-full items-start gap-3 p-5 text-start" aria-expanded={isOpen} onClick={() => toggle(topic.id)}>
                    <span className="min-w-0 flex-1"><span className="block text-lg font-bold text-ink">{topic.title}</span><span className="mt-1 block text-xs text-mute">{topic.authorName} · {formatDate(topic.createdAt)}</span></span>
                    <span className="mt-1 flex items-center gap-1 text-xs text-mute"><MessageCircle size={15} />{comments.length}</span>
                    <ChevronDown size={18} className={`mt-1 text-mute transition-transform ${isOpen ? "rotate-180" : ""}`} />
                  </button>
                  {isOpen && (
                    <div className="border-t border-line p-5">
                      {editing?.id === topic.id ? (
                        <div className="space-y-3">
                          <input aria-label="כותרת" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} className="field" />
                          <RichEditor value={editing.body} onChange={(body) => setEditing({ ...editing, body })} placeholder="תוכן העדכון" />
                          <div className="flex gap-2"><button className="btn btn-primary" disabled={busy} onClick={() => void act(() => request("PATCH", { topicId: topic.id, action: "edit", title: editing.title, body: editing.body })).then((ok) => ok && setEditing(null))}>שמירה</button><button className="btn btn-outline" onClick={() => setEditing(null)}>ביטול</button></div>
                        </div>
                      ) : <div className="rich break-words leading-7 text-ink" dangerouslySetInnerHTML={{ __html: formatText(topic.body) }} />}
                      {admin && editing?.id !== topic.id && <div className="mt-4 flex gap-2"><button className="btn btn-outline" onClick={() => setEditing({ id: topic.id, title: topic.title, body: topic.body })}><Pencil size={15} />עריכה</button><button className="btn btn-outline !text-danger" disabled={busy} onClick={() => { if (window.confirm("למחוק את העדכון וכל התגובות שבו?")) void act(() => request("PATCH", { topicId: topic.id, action: "delete" })); }}><Trash2 size={15} />מחיקה</button></div>}
                      <div className="mt-6 space-y-3 border-t border-line pt-5">
                        {comments.map((item) => (
                          <div key={item.id} className={`rounded-lg bg-soft p-3.5 ${item.replyTo ? "ms-6" : ""}`}>
                            <div className="flex items-center justify-between gap-3"><b className="text-sm text-ink">{item.username}</b><span className="text-xs text-mute">{formatDate(item.createdAt)}</span></div>
                            <div className="rich mt-1 break-words text-sm leading-7 text-ink" dangerouslySetInnerHTML={{ __html: formatText(item.body) }} />
                            <div className="mt-1.5 flex gap-4">
                              {user && <button onClick={() => { setReplyTo(item.id); setComment(""); }} className="inline-flex items-center gap-1 text-xs font-bold text-brand"><Reply size={14} />תגובה</button>}
                              {admin && <button disabled={busy} onClick={() => { if (window.confirm("למחוק את התגובה?")) void act(() => request("DELETE", { topicId: topic.id, commentId: item.id })); }} className="text-xs font-bold text-danger">מחיקה</button>}
                            </div>
                          </div>
                        ))}
                        {user ? (
                          <div>
                            <div className="mb-1.5 flex justify-between text-xs font-bold text-mute"><span>{replyTo ? `תגובה ל${comments.find((c) => c.id === replyTo)?.username ?? "הודעה"}` : "תגובה חדשה"}</span>{replyTo && <button onClick={() => setReplyTo(undefined)}>ביטול</button>}</div>
                            <RichEditor value={comment} onChange={setComment} placeholder="כתבו תגובה" />
                            <button disabled={busy || !comment.trim()} onClick={() => void act(() => request("PATCH", { topicId: topic.id, body: comment, replyTo })).then((ok) => { if (ok) { setComment(""); setReplyTo(undefined); } })} className="btn btn-primary mt-3"><Send size={16} />שליחה</button>
                          </div>
                        ) : <p className="text-sm text-mute">כדי להגיב יש <Link to="/login" state={{ from: "/updates" }} className="font-bold text-brand underline">להתחבר</Link>.</p>}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
    </div>
  );
}
