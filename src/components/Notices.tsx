import { useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bell, BellRing, Gauge, Mail, Mic, Settings, Trash2, X, type LucideIcon } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import { checkServer, dismiss, markRead, useNotices, worker, desktopAllowed, getPrefs, type NoticeType } from "../lib/notify";
import { Menu } from "./ui";

const ICONS: Record<NoticeType, LucideIcon> = { speech: Mic, admin: Mail, update: BellRing, quota: Gauge };
const ago = (at: number) => { const m = Math.round((Date.now() - at) / 60_000); return m < 1 ? "עכשיו" : m < 60 ? `לפני ${m} דק׳` : m < 1440 ? `לפני ${Math.round(m / 60)} שע׳` : new Date(at).toLocaleDateString("he-IL"); };

/** בודק תשובות ועדכונים חדשים כל עוד האתר פתוח. מותקן פעם אחת. */
export function NoticeWatcher() {
  const { user, loading } = useAuth(), last = useRef(0), id = user?.userId ?? null, admin = user?.role === "admin";
  useEffect(() => {
    if (loading) return;
    const check = (force = false) => { if (!force && (document.hidden || Date.now() - last.current < 60_000)) return; last.current = Date.now(); void checkServer(id, admin); };
    check(true);
    const timer = setInterval(check, 180_000), focus = () => check(), message = (e: MessageEvent) => { if (e.data?.type === "voicemaster:check") check(true); };
    document.addEventListener("visibilitychange", focus); navigator.serviceWorker?.addEventListener("message", message);
    if (getPrefs().desktop && desktopAllowed()) void worker().catch(() => undefined);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", focus); navigator.serviceWorker?.removeEventListener("message", message); };
  }, [admin, id, loading]);
  return null;
}

export function NoticeBell({ compact, up = false, align = "start" }: { compact?: boolean; up?: boolean; align?: "start" | "end" }) {
  const { list } = useNotices(), navigate = useNavigate(), unread = list.filter((n) => !n.read).length;
  const badge = unread > 0 && <span className="absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold tabular-nums text-white">{unread > 9 ? "9+" : unread}</span>;
  return (
    <Menu up={up} align={align} className="w-[min(22rem,calc(100vw-1.5rem))] !p-0" button={(p) => (
      <button {...p} data-guide="nav.notices" className={compact ? "btn-icon" : "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold text-mute hover:bg-soft hover:text-ink"} aria-label={unread ? `התראות, ${unread} חדשות` : "התראות"} title="התראות" onClick={() => { p.onClick(); setTimeout(() => markRead(), 1500); }}>
        <span className="relative"><Bell size={19} />{badge}</span>{!compact && "התראות"}
      </button>
    )}>
      <div className="flex items-center gap-1 border-b border-line px-3 py-2"><b className="flex-1 text-sm text-ink">התראות</b>{list.length > 0 && <button className="btn-icon !size-8" onClick={() => dismiss()} title="ניקוי הכול" aria-label="ניקוי כל ההתראות"><Trash2 size={15} /></button>}<Link to="/settings/notifications" data-close className="btn-icon !size-8" title="הגדרות ההתראות" aria-label="הגדרות ההתראות"><Settings size={15} /></Link></div>
      <ul className="scroll-thin max-h-[min(24rem,60vh)] overflow-y-auto p-1.5">
        {list.map((n) => { const Icon = ICONS[n.type] ?? Bell; return (
          <li key={n.id} className="flex items-start gap-1 rounded-lg hover:bg-soft">
            <button data-close className="flex min-w-0 flex-1 items-start gap-2.5 p-2.5 text-start" onClick={() => { markRead(n.id); if (n.href) navigate(n.href); }}><Icon size={17} className={`mt-0.5 shrink-0 ${n.type === "quota" ? "text-danger" : "text-brand"}`} /><span className="min-w-0"><b className="block text-sm text-ink">{n.title}{!n.read && <span className="sr-only"> (חדש)</span>}</b>{n.body && <span className="line-clamp-2 text-xs leading-5 text-mute">{n.body}</span>}<span className="block text-xs text-mute">{ago(n.at)}</span></span></button>
            <button className="btn-icon !size-7 mt-1.5" onClick={() => dismiss(n.id)} aria-label={`הסרת ההתראה ${n.title}`}><X size={14} /></button>
          </li>); })}
        {!list.length && <li className="px-3 py-8 text-center text-sm text-mute">אין התראות</li>}
      </ul>
    </Menu>
  );
}
