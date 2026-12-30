import { Suspense, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Bot, CloudOff, Home, Loader2, LogIn, LogOut, Menu as MenuIcon, Moon, PanelRightClose, PanelRightOpen, Settings, ShieldCheck, Sun } from "lucide-react";
import { useDarkMode } from "../hooks/useDarkMode";
import { useAuth } from "../lib/AuthContext";
import { useAppStore } from "../lib/AppStore";
import { useToast } from "../lib/ToastContext";
import { openStudio } from "../lib/studio/store";
import { stop as stopPlayback } from "../lib/studio/player";
import { AgentBridge, AgentStatus } from "./AgentStatus";
import { useGoogleResult } from "./Google";
import GuideOverlay from "./GuideOverlay";
import { NoticeBell, NoticeWatcher } from "./Notices";
import { Menu } from "./ui";
import { Brand } from "./Brand";
import { setWorkPrefs, usePrefs } from "../lib/prefs";
import { useA11y } from "../lib/a11y";
import { BlockedScreen, RestrictedPage } from "./Access";
import { FEATURE_OF } from "../lib/permit";
import { applyMeta, metaOf } from "../lib/seo";
import { EXTRA, MORE, WORK, type Item } from "./nav";
import { SiteFooter } from "./Public";
import { trackCrash, trackPage } from "../lib/usage";

/** פס שעוקב אחרי הסמן ומדגיש שורה אחת. */
function ReadingRuler() {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => { const move = (e: PointerEvent) => { if (bar.current) bar.current.style.top = `${e.clientY}px`; }; window.addEventListener("pointermove", move); window.addEventListener("pointerdown", move); return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerdown", move); }; }, []);
  return <div ref={bar} className="reading-ruler" style={{ top: "50%" }} aria-hidden="true" />;
}

/** שם הפריט ליד הסמל בסרגל המקופל, במעבר עכבר או בניווט במקלדת. */
function useSideTip() {
  const [tip, setTip] = useState<{ text: string; top: number; right: number } | null>(null);
  const show = (e: { target: EventTarget }) => { const el = (e.target as HTMLElement).closest?.<HTMLElement>("[data-tip]"); if (!el) return setTip(null); const box = el.getBoundingClientRect(); setTip({ text: el.dataset.tip!, top: box.top + box.height / 2, right: innerWidth - box.left + 10 }); }, hide = () => setTip(null);
  return { bind: { onMouseOver: show, onFocus: show, onMouseLeave: hide, onBlur: hide, onClick: hide }, element: tip && <div role="tooltip" className="pointer-events-none fixed z-[70] hidden -translate-y-1/2 whitespace-nowrap rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-bold text-ink shadow-lg lg:block" style={{ top: tip.top, right: tip.right }}>{tip.text}</div> };
}

export default function Layout() {
  const { ruler } = useA11y();
  const { isDark, toggle } = useDarkMode();
  const { user, logout, unavailable, blocked } = useAuth();
  const { ownerId } = useAppStore();
  const showToast = useToast(), navigate = useNavigate(), { pathname } = useLocation();
  // האולפן והשיחה ממלאים את כל גובה המסך.
  const studio = pathname === "/editor", chat = pathname === "/agent", full = studio || chat;
  const { sideCollapsed } = usePrefs(), slim = studio || sideCollapsed, tip = useSideTip();
  const open = metaOf(pathname).index;
  useGoogleResult();
  useEffect(() => applyMeta(pathname), [pathname]);

  useEffect(() => { if (ownerId) void openStudio(ownerId); }, [ownerId]);
  useEffect(() => { if (!full) window.scrollTo(0, 0); }, [pathname, full]);
  useEffect(() => { const seen = setTimeout(() => trackPage(pathname)); const crash = () => trackCrash(pathname); window.addEventListener("error", crash); window.addEventListener("unhandledrejection", crash); return () => { clearTimeout(seen); window.removeEventListener("error", crash); window.removeEventListener("unhandledrejection", crash); }; }, [pathname, user?.userId]);
  useEffect(() => {
    const open = () => navigate("/agent"), onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.code === "KeyJ") { e.preventDefault(); open(); } };
    window.addEventListener("keydown", onKey); window.addEventListener("voicemaster:agent", open);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("voicemaster:agent", open); };
  }, [navigate]);

  const signOut = async () => {
    try { stopPlayback(); await logout(); navigate("/"); } catch (error) { showToast(error instanceof Error ? error.message : "לא ניתן להתנתק כרגע"); }
  };
  const navItem = ({ to, label, icon: Icon }: Item) => (
    <NavLink key={to} to={to} data-guide={`nav.${to.slice(1)}`} data-tip={slim ? label : undefined} aria-label={label}
      className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-bold transition-colors ${slim ? "justify-center" : ""} ${isActive ? "bg-brand/15 text-brand" : "text-mute hover:bg-soft hover:text-ink"}`}>
      <Icon size={19} className="shrink-0" />{!slim && label}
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

  const feature = FEATURE_OF[pathname], limit = feature && user?.restrictions?.[feature];
  if (blocked) return <BlockedScreen limit={blocked} />;
  return (
    <div className="flex min-h-dvh">
      <a href="#content" className="skip-link btn btn-primary">דילוג לתוכן</a>
      <div className="backdrop" data-view={studio ? "studio" : pathname === "/" ? "home" : "work"} aria-hidden="true" />
      {tip.element}
      <aside {...tip.bind} className={`sticky top-0 z-30 hidden h-dvh shrink-0 flex-col border-e border-line bg-surface/90 p-3 lg:flex ${slim ? "w-[68px]" : "w-60"}`}>
        <Link to="/" className={`mb-4 flex items-center gap-2 px-1 py-1 ${slim ? "justify-center" : ""}`} aria-label="מאסטר קול, דף הבית">
          <img src="/voicemaster-logo.png" alt="" className="h-9 w-11 object-contain" />
          {!slim && <Brand />}
        </Link>
        <NavLink to="/agent" data-guide="nav.agent" title="הסוכן האישי (Ctrl+J)" aria-label="הסוכן האישי" data-tip={slim ? "הסוכן האישי" : undefined}
          className={`mb-4 flex items-center gap-3 rounded-lg bg-brand px-3 py-2.5 text-sm font-bold text-onbrand hover:bg-brand/90 ${slim ? "justify-center" : ""}`}>
          <Bot size={19} className="shrink-0" />{!slim && "הסוכן האישי"}
        </NavLink>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          <nav className="space-y-0.5" aria-label="כלי העבודה">{[...WORK, ...EXTRA].map(navItem)}</nav>
          <nav className="mt-2 space-y-0.5 border-t border-line pt-2" aria-label="מידע">{MORE.map(navItem)}</nav>
        </div>
        <div className="mb-1.5 border-t border-line" />
        {!studio && <button type="button" className={`mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-bold text-mute hover:bg-soft hover:text-ink ${slim ? "justify-center" : ""}`} aria-expanded={!slim} data-guide="nav.collapse" data-tip={slim ? "הרחבת הסרגל" : undefined} aria-label={slim ? "הרחבת הסרגל" : "קיפול הסרגל"} onClick={() => setWorkPrefs({ sideCollapsed: !slim })}>{slim ? <PanelRightOpen size={19} className="shrink-0" /> : <><PanelRightClose size={19} className="shrink-0" />קיפול הסרגל</>}</button>}
        <div className={slim ? "flex justify-center py-1" : ""}><NoticeBell up compact={slim} /></div>
        <Menu up button={(p) => (
          <button {...p} data-guide="nav.account" className={`flex w-full items-center gap-2.5 rounded-lg p-2 text-start hover:bg-soft ${slim ? "justify-center" : ""}`} aria-label="חשבון והגדרות">
            {avatar}{!slim && <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink">{user?.username ?? "חשבון והגדרות"}</span>}
          </button>
        )}>{accountItems}</Menu>
      </aside>

      <div className={`flex min-w-0 flex-1 flex-col ${full ? "h-dvh" : ""}`}>
        <header className="sticky top-0 z-40 flex items-center gap-1 border-b border-line bg-surface px-3 py-2 lg:hidden">
          <Link to="/" className="flex min-w-0 flex-1 items-center gap-2"><img src="/voicemaster-logo.png" alt="" className="h-8 w-10 object-contain" /><span className="truncate font-display text-lg text-ink">מאסטר קול</span></Link>
          <Link to="/agent" className="btn btn-primary !min-h-9 !px-3" data-guide="nav.agent"><Bot size={17} />הסוכן</Link>
          <NoticeBell compact align="end" />
          <Menu align="end" className="scroll-thin max-h-[80vh] overflow-y-auto" button={(p) => <button {...p} data-guide="nav.account" className="btn-icon" aria-label="תפריט"><MenuIcon size={20} /></button>}>
            {accountItems}
            <div className="my-1 border-t border-line" />
            <Link className="menu-item" to="/"><Home size={16} />דף הבית</Link>
            {[...EXTRA, ...MORE].map(({ to, label, icon: Icon }) => <Link key={to} className="menu-item" to={to}><Icon size={16} />{label}</Link>)}
          </Menu>
        </header>
        {unavailable && (
          <div className="flex items-center gap-2.5 border-b border-line bg-soft px-4 py-2 text-sm text-ink" role="status">
            <CloudOff size={16} className="shrink-0 text-mute" />
            <span>שרת החשבונות אינו זמין כרגע. אפשר ליצור ולערוך כרגיל, והכול נשמר בדפדפן הזה.</span>
          </div>
        )}
        <main id="content" tabIndex={-1} className={full ? "flex min-h-0 flex-1 flex-col pb-[60px] lg:pb-0" : "page mx-auto outline-none w-full max-w-6xl flex-1 px-4 pt-6 sm:px-6 lg:pb-12 lg:pt-9 " + (open ? "pb-12" : "pb-24")}>
          <Suspense fallback={<div className="flex flex-1 items-center justify-center py-24"><Loader2 className="animate-spin text-brand" /></div>}>{limit ? <RestrictedPage feature={feature} limit={limit} /> : <Outlet />}</Suspense>
        </main>
        {open && <SiteFooter />}
      </div>

      <AgentBridge />
      <NoticeWatcher />
      {ruler && <ReadingRuler />}
      <AgentStatus />
      <GuideOverlay />
      <nav className="fixed inset-x-0 bottom-0 z-40 grid h-[60px] grid-cols-5 border-t border-line bg-surface lg:hidden" aria-label="כלי העבודה">
        {WORK.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} data-guide={`nav.${to.slice(1)}`} className={({ isActive }) => `flex flex-col items-center justify-center gap-0.5 text-xs font-bold ${isActive ? "text-brand" : "text-mute"}`}><Icon size={20} />{label}</NavLink>
        ))}
      </nav>
    </div>
  );
}
