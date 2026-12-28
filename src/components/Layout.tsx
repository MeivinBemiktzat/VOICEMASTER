import { Suspense, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AudioLines, Bell, Bot, CloudOff, Home, Info, Library, Loader2, LogIn, LogOut, Mail, Menu as MenuIcon, Mic, Moon, Music, Podcast, Settings, ShieldCheck, Sun, type LucideIcon } from "lucide-react";
import { useDarkMode } from "../hooks/useDarkMode";
import { useAuth } from "../lib/AuthContext";
import { useAppStore } from "../lib/AppStore";
import { useToast } from "../lib/ToastContext";
import { openStudio } from "../lib/studio/store";
import { stop as stopPlayback } from "../lib/studio/player";
import AgentPanel from "./AgentPanel";
import GuideOverlay from "./GuideOverlay";
import { Menu } from "./ui";

interface Item { to: string; label: string; icon: LucideIcon }
const WORK: Item[] = [
  { to: "/narration", label: "קריינות", icon: Mic },
  { to: "/podcast", label: "פודקאסט", icon: Podcast },
  { to: "/music", label: "מוזיקה", icon: Music },
  { to: "/editor", label: "אולפן", icon: AudioLines },
  { to: "/history", label: "ספרייה", icon: Library },
];
const MORE: Item[] = [
  { to: "/updates", label: "עדכונים", icon: Bell },
  { to: "/about", label: "אודות", icon: Info },
  { to: "/contact", label: "יצירת קשר", icon: Mail },
];

export default function Layout() {
  const { isDark, toggle } = useDarkMode();
  const { user, logout, unavailable } = useAuth();
  const { ownerId } = useAppStore();
  const showToast = useToast(), navigate = useNavigate(), { pathname } = useLocation();
  const [agentOpen, setAgentOpen] = useState(false), [agentUsed, setAgentUsed] = useState(false);
  const studio = pathname === "/editor";

  useEffect(() => { if (ownerId) void openStudio(ownerId); }, [ownerId]);
  useEffect(() => { if (agentOpen) setAgentUsed(true); }, [agentOpen]);
  useEffect(() => { if (!studio) window.scrollTo(0, 0); }, [pathname, studio]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.code === "KeyJ") { e.preventDefault(); setAgentOpen((o) => !o); } };
    const onOpen = () => setAgentOpen(true);
    // במסך צר הפאנל מכסה הכול, ולכן הוא נסגר כשהסוכן מראה משהו באתר. המשימה עצמה ממשיכה.
    const onTuck = () => { if (window.innerWidth < 1024) setAgentOpen(false); };
    window.addEventListener("keydown", onKey); window.addEventListener("voicemaster:agent", onOpen); window.addEventListener("voicemaster:agent-tuck", onTuck);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("voicemaster:agent", onOpen); window.removeEventListener("voicemaster:agent-tuck", onTuck); };
  }, []);

  const signOut = async () => {
    try { stopPlayback(); await logout(); navigate("/"); } catch (error) { showToast(error instanceof Error ? error.message : "לא ניתן להתנתק כרגע"); }
  };
  const navItem = ({ to, label, icon: Icon }: Item) => (
    <NavLink key={to} to={to} data-guide={`nav.${to.slice(1)}`} title={studio ? label : undefined} aria-label={label}
      className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold transition-colors ${studio ? "justify-center" : ""} ${isActive ? "bg-brand/15 text-brand" : "text-mute hover:bg-soft hover:text-ink"}`}>
      <Icon size={19} className="shrink-0" />{!studio && label}
    </NavLink>
  );
  const accountItems = (
    <>
      {user && <div className="mb-1 truncate border-b border-line px-3 pb-2 pt-1 text-sm font-bold text-ink">{user.username}</div>}
      <Link className="menu-item" to="/settings"><Settings size={16} />הגדרות</Link>
      {user?.role === "admin" && <Link className="menu-item" to="/admin"><ShieldCheck size={16} />ממשק ניהול</Link>}
      <button className="menu-item" onClick={toggle}>{isDark ? <Sun size={16} /> : <Moon size={16} />}{isDark ? "מצב בהיר" : "מצב כהה"}</button>
      {user ? <button className="menu-item !text-danger" onClick={() => void signOut()}><LogOut size={16} />התנתקות</button> : <Link className="menu-item" to="/login"><LogIn size={16} />התחברות או הרשמה</Link>}
    </>
  );
  const avatar = (
    <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand text-sm font-bold text-onbrand">
      {user?.avatarUrl ? <img src={user.avatarUrl} alt="" className="size-full object-cover" /> : user ? user.username.slice(0, 1) : <Settings size={16} />}
    </span>
  );

  return (
    <div className="flex min-h-dvh">
      <div className="backdrop" data-view={studio ? "studio" : pathname === "/" ? "home" : "work"} aria-hidden="true" />
      <aside className={`sticky top-0 z-30 hidden h-dvh shrink-0 flex-col border-e border-line bg-surface/90 p-3 lg:flex ${studio ? "w-[68px]" : "w-60"}`}>
        <Link to="/" className={`mb-4 flex items-center gap-2 px-1 py-1 ${studio ? "justify-center" : ""}`} aria-label="VoiceMaster, דף הבית">
          <img src="/voicemaster-logo.png" alt="" className="h-9 w-11 object-contain" />
          {!studio && <span className="font-display text-xl text-ink" dir="ltr">VoiceMaster</span>}
        </Link>
        <button onClick={() => setAgentOpen((o) => !o)} aria-pressed={agentOpen} data-guide="nav.agent" title="הסוכן האישי (Ctrl+J)" aria-label="הסוכן האישי"
          className={`mb-4 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold ${studio ? "justify-center" : ""} ${agentOpen ? "bg-soft text-ink" : "bg-brand text-onbrand hover:bg-brand/90"}`}>
          <Bot size={19} className="shrink-0" />{!studio && "הסוכן האישי"}
        </button>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          <nav className="space-y-1" aria-label="כלי העבודה">{WORK.map(navItem)}</nav>
          <nav className="mt-4 space-y-1 border-t border-line pt-4" aria-label="מידע">{MORE.map(navItem)}</nav>
        </div>
        <Menu up button={(p) => (
          <button {...p} data-guide="nav.account" className={`flex w-full items-center gap-2.5 rounded-lg p-2 text-start hover:bg-soft ${studio ? "justify-center" : ""}`} aria-label="חשבון והגדרות">
            {avatar}{!studio && <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink">{user?.username ?? "חשבון והגדרות"}</span>}
          </button>
        )}>{accountItems}</Menu>
      </aside>

      <div className={`flex min-w-0 flex-1 flex-col ${studio ? "h-dvh" : ""}`}>
        <header className="sticky top-0 z-40 flex items-center gap-1 border-b border-line bg-surface px-3 py-2 lg:hidden">
          <Link to="/" className="flex min-w-0 flex-1 items-center gap-2"><img src="/voicemaster-logo.png" alt="" className="h-8 w-10 object-contain" /><span className="truncate font-display text-lg text-ink" dir="ltr">VoiceMaster</span></Link>
          <button className="btn btn-primary !min-h-9 !px-3" data-guide="nav.agent" onClick={() => setAgentOpen(true)}><Bot size={17} />הסוכן</button>
          <Menu align="end" button={(p) => <button {...p} data-guide="nav.account" className="btn-icon" aria-label="תפריט"><MenuIcon size={20} /></button>}>
            {accountItems}
            <div className="my-1 border-t border-line" />
            <Link className="menu-item" to="/"><Home size={16} />דף הבית</Link>
            {MORE.map(({ to, label, icon: Icon }) => <Link key={to} className="menu-item" to={to}><Icon size={16} />{label}</Link>)}
          </Menu>
        </header>
        {unavailable && (
          <div className="flex items-center gap-2.5 border-b border-line bg-soft px-4 py-2 text-sm text-ink" role="status">
            <CloudOff size={16} className="shrink-0 text-mute" />
            <span>שרת החשבונות אינו זמין כרגע. אפשר ליצור ולערוך כרגיל, והכול נשמר בדפדפן הזה.</span>
          </div>
        )}
        <main className={studio ? "flex min-h-0 flex-1 flex-col pb-[60px] lg:pb-0" : "page mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:px-6 lg:pb-12 lg:pt-9"}>
          <Suspense fallback={<div className="flex flex-1 items-center justify-center py-24"><Loader2 className="animate-spin text-brand" /></div>}><Outlet /></Suspense>
        </main>
      </div>

      {/* הפאנל נשאר טעון גם כשהוא סגור, כדי שמשימה שרצה תמשיך לעבוד על נתונים עדכניים. */}
      {(agentOpen || agentUsed) && (
        <div className={`${agentOpen ? "" : "hidden"} fixed inset-0 z-50 lg:sticky lg:inset-auto lg:top-0 lg:z-30 lg:h-dvh lg:w-[360px] lg:shrink-0 lg:border-s lg:border-line`}>
          <AgentPanel open={agentOpen} onClose={() => setAgentOpen(false)} />
        </div>
      )}

      <GuideOverlay />
      <nav className="fixed inset-x-0 bottom-0 z-40 grid h-[60px] grid-cols-5 border-t border-line bg-surface lg:hidden" aria-label="כלי העבודה">
        {WORK.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} data-guide={`nav.${to.slice(1)}`} className={({ isActive }) => `flex flex-col items-center justify-center gap-0.5 text-xs font-bold ${isActive ? "text-brand" : "text-mute"}`}><Icon size={20} />{label}</NavLink>
        ))}
      </nav>
    </div>
  );
}
