import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { setPermitAccount, type Limit, type Restrictions } from "./permit";

export type User = { userId: string; username: string; role: "user" | "admin"; avatarUrl?: string; /** מחובר לחשבון Google */ google?: boolean; /** פעולות שהנהלת האתר הגבילה, והסיבה */ restrictions?: Restrictions; hasPassword?: boolean };
export interface Details { fullName?: string; email?: string; phone?: string; organization?: string }
export interface Account { details: Details; hasPassword: boolean; google: boolean; createdAt?: string; /** ההתחברות טרייה, ולכן אפשר לקבוע סיסמה בחשבון Google */ fresh: boolean }

interface AuthValue {
  user: User | null;
  loading: boolean;
  /** החשבון חסום לגמרי */
  blocked: Limit | null;
  /** שרת החשבונות אינו זמין. היצירה והעריכה ממשיכות לעבוד במצב מקומי. */
  unavailable: boolean;
  /** מותר להפיק קריינות: משתמש מחובר, או מצב מקומי בזמן תקלה בשרת */
  canCreate: boolean;
  refresh: () => Promise<void>;
  register: (username: string, password: string) => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  uploadAvatar: (file: File) => Promise<void>;
  account: () => Promise<Account>;
  saveDetails: (details: Details) => Promise<Details>;
  changePassword: (current: string, next: string) => Promise<void>;
  endOtherSessions: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);
const LAST_USER = "voicemaster_last_user";

export class AuthError extends Error {
  constructor(message: string, readonly status: number, readonly data: any) { super(message); }
}

async function call(action: string, init: RequestInit = {}): Promise<any> {
  let response: Response;
  try { response = await fetch(`/api/auth?action=${encodeURIComponent(action)}`, { credentials: "same-origin", ...init }); }
  catch { throw new AuthError("אין חיבור לשרת. בדקו את החיבור לאינטרנט.", 0, {}); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new AuthError(data.error || "שגיאת התחברות", response.status, data);
  return data;
}
const post = (action: string, body?: unknown) => call(action, {
  method: "POST",
  ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
});

function rememberedUser(): User | null {
  try { return JSON.parse(localStorage.getItem(LAST_USER) || "null"); } catch { return null; }
}
function remember(user: User | null) {
  try {
    if (user) localStorage.setItem(LAST_USER, JSON.stringify({ userId: user.userId, username: user.username, role: "user" }));
    else localStorage.removeItem(LAST_USER);
  } catch { /* אחסון חסום */ }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [blocked, setBlocked] = useState<Limit | null>(null);
  const setUser = useCallback((next: User | null) => { setUserState(next); remember(next); setUnavailable(false); setBlocked(null); }, []);

  const refresh = useCallback(async () => {
    try { setUser((await call("me")).user ?? null); }
    catch (error) {
      const { status, data } = error as AuthError;
      if (status === 401) setUser(null);
      else if (status === 403 && data?.code === "BLOCKED") { setUserState(null); setUnavailable(false); setBlocked({ reason: data.reason ?? "", until: data.until }); }
      else {
        // תקלה בשרת אינה ניתוק: ממשיכים עם המשתמש האחרון, כדי שההקלטות שלו יישארו נגישות.
        const last = rememberedUser();
        setUnavailable(true);
        setUserState(last && (!data?.userId || data.userId === last.userId) ? last : null);
      }
    } finally { setLoading(false); }
  }, [setUser]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { setPermitAccount(!!user && !unavailable, () => void refresh()); }, [user, unavailable, refresh]);
  // הגבלה או הסרה של הגבלה מתעדכנות גם בלשונית פתוחה.
  useEffect(() => {
    if (!user && !blocked) return;
    let last = Date.now();
    const check = () => { if (!document.hidden && Date.now() - last > 60_000) { last = Date.now(); void refresh(); } };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [user, blocked, refresh]);
  // כשהשרת נפל, בודקים מדי פעם אם חזר.
  useEffect(() => {
    if (!unavailable) return;
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 180_000);
    return () => window.clearInterval(timer);
  }, [unavailable, refresh]);

  const value = useMemo<AuthValue>(() => ({
    user, loading, blocked, unavailable, canCreate: !!user || unavailable, refresh,
    register: async (username, password) => setUser((await post("register", { username, password })).user),
    login: async (username, password) => {
      try { setUser((await post("login", { username, password })).user); }
      catch (error) { if ((error as AuthError).data?.code === "BLOCKED") void refresh(); throw error; }
    },
    account: () => call("account"),
    saveDetails: async (details) => (await post("details", details)).details,
    changePassword: async (current, next) => { await post("password", { current, next }); await refresh(); },
    endOtherSessions: async () => { await post("sessions"); },
    logout: async () => { await post("logout"); setUser(null); },
    uploadAvatar: async (file) => {
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("יש להעלות PNG, JPG או WebP");
      if (file.size > 4 * 1024 * 1024) throw new Error("התמונה גדולה מדי. אפשר להעלות עד 4MB.");
      setUser((await call("avatar", { method: "POST", headers: { "Content-Type": file.type }, body: file })).user);
    },
  }), [user, loading, blocked, unavailable, refresh, setUser]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
