/** מרכז ההתראות: צליל, רשימה באתר, והתראה של מערכת ההפעלה כשהמשתמש אישר. */
import { useSyncExternalStore } from "react";

export type NoticeType = "speech" | "admin" | "update" | "quota";
export interface Notice { id: string; type: NoticeType; title: string; body?: string; href?: string; at: number; read: boolean }
export const NOTICE_TYPES: Array<{ value: NoticeType; label: string; hint: string }> = [
  { value: "speech", label: "קריינות מוכנה", hint: "קריינות, פודקאסט, מוזיקה או תמלול שהסתיימו" },
  { value: "admin", label: "הודעה מהניהול", hint: "תשובה לפנייה ששלחתם" },
  { value: "update", label: "עדכון באתר", hint: "עדכון חדש שפורסם" },
  { value: "quota", label: "מכסה עומדת להסתיים", hint: "לפני שנגמרות הבקשות או הקרדיטים" },
];
export interface NoticePrefs { sound: boolean; volume: number; desktop: boolean; types: Record<NoticeType, boolean> }
export const DEFAULT_PREFS: NoticePrefs = { sound: true, volume: 60, desktop: false, types: { speech: true, admin: true, update: true, quota: true } };

const PREFS = "voicemaster_notify_prefs", LIST = "voicemaster_notices", KEYS = "voicemaster_notice_keys", MAX = 40;
const load = <T,>(key: string, fallback: T): T => { try { return (JSON.parse(localStorage.getItem(key) || "null") as T) ?? fallback; } catch { return fallback; } };
const store = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* אחסון חסום */ } };

const saved = load<Partial<NoticePrefs>>(PREFS, {});
let prefs: NoticePrefs = { ...DEFAULT_PREFS, ...saved, types: { ...DEFAULT_PREFS.types, ...saved.types } }, list = load<Notice[]>(LIST, []).filter((n) => n && typeof n.id === "string").slice(0, MAX), snapshot = { prefs, list };
const listeners = new Set<() => void>(), publish = () => { snapshot = { prefs, list }; listeners.forEach((l) => l()); };
export const useNotices = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => snapshot);
export const getPrefs = () => prefs;
export function setPrefs(patch: Partial<NoticePrefs>) { prefs = { ...prefs, ...patch }; store(PREFS, prefs); publish(); }
const setList = (next: Notice[]) => { list = next.slice(0, MAX); store(LIST, list); publish(); };
export const markRead = (id?: string) => setList(list.map((n) => (!id || n.id === id ? { ...n, read: true } : n)));
export const dismiss = (id?: string) => setList(id ? list.filter((n) => n.id !== id) : []);

/** צלילים קצרים שמחושבים בדפדפן: עולה כשמשהו מוכן, כפול להודעה, נמוך לאזהרה. */
const TUNES: Record<NoticeType, Array<[number, number]>> = { speech: [[659, 0], [784, 0.11], [1047, 0.22]], admin: [[880, 0], [880, 0.16]], update: [[587, 0], [880, 0.14]], quota: [[523, 0], [392, 0.18]] };
let ctx: AudioContext | null = null;
export async function playNotice(type: NoticeType, volume = prefs.volume): Promise<void> {
  try {
    ctx ??= new AudioContext();
    // לפני לחיצה ראשונה בעמוד הדפדפן חוסם צליל, וההמתנה לא נגמרת. במקרה כזה מוותרים.
    if (ctx.state !== "running") await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 300))]);
    if (ctx.state !== "running") return;
    for (const [frequency, delay] of TUNES[type]) {
      const at = ctx.currentTime + delay + 0.02, osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "sine"; osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime((volume / 100) * 0.28, at + 0.012); gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
      osc.connect(gain).connect(ctx.destination); osc.start(at); osc.stop(at + 0.45);
    }
  } catch { /* אין התקן שמע */ }
}

export const desktopSupported = () => typeof Notification !== "undefined" && "serviceWorker" in navigator;
export const desktopAllowed = () => desktopSupported() && Notification.permission === "granted";
export const worker = () => navigator.serviceWorker.register("/sw.js");
async function showDesktop(notice: Notice) {
  if (!prefs.desktop || !desktopAllowed()) return;
  // כשהמשתמש מסתכל על האתר ההתראה כבר מוצגת בו.
  if (document.visibilityState === "visible" && document.hasFocus()) return;
  try { await (await worker()).showNotification(notice.title, { body: notice.body, icon: "/voicemaster-logo.png", tag: notice.id, dir: "rtl", lang: "he", data: { href: notice.href ?? "/" } }); } catch (error) { console.warn("[VoiceMaster][notify]", error); }
}

/** key מונע התראה כפולה על אותו אירוע, גם בין לשוניות ואחרי רענון. */
export function notify(input: { type: NoticeType; title: string; body?: string; href?: string; key?: string }): void {
  if (!prefs.types[input.type]) return;
  const id = input.key ?? crypto.randomUUID();
  // גם התראה שהמשתמש הסיר לא תחזור על אותו אירוע.
  if (input.key) { const keys = load<string[]>(KEYS, []); if (keys.includes(id)) return; store(KEYS, [id, ...keys].slice(0, 150)); }
  const notice: Notice = { id, type: input.type, title: input.title, body: input.body?.slice(0, 200), href: input.href, at: Date.now(), read: false };
  setList([notice, ...list]);
  if (prefs.sound) void playNotice(input.type);
  void showDesktop(notice);
  window.dispatchEvent(new CustomEvent("voicemaster:notice", { detail: notice }));
}

// ───────────── התראות גם כשהאתר סגור ─────────────

const bytes = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
/** מבקש הרשאה ורושם את הדפדפן. signedIn: רק למשתמש מחובר אפשר לשלוח התראה כשהאתר סגור. */
export async function enableDesktop(signedIn: boolean): Promise<{ closedToo: boolean }> {
  if (!desktopSupported()) throw new Error("הדפדפן הזה אינו תומך בהתראות. באייפון צריך להוסיף קודם את האתר למסך הבית.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("הדפדפן חסם את ההתראות. אפשר לאשר אותן בהגדרות האתר, דרך הסמל שליד הכתובת.");
  await worker(); setPrefs({ desktop: true });
  return { closedToo: signedIn ? await subscribePush().catch((error) => { console.warn("[VoiceMaster][push]", error); return false; }) : false };
}
async function subscribePush(): Promise<boolean> {
  const response = await fetch("/api/events?action=push-key", { credentials: "same-origin" });
  if (!response.ok) return false;
  const { publicKey } = await response.json(), registration = await navigator.serviceWorker.ready;
  if (!registration.pushManager) return false;
  const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
  return (await fetch("/api/events?action=push-subscribe", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscription: subscription.toJSON() }) })).ok;
}
export async function disableDesktop(): Promise<void> {
  setPrefs({ desktop: false });
  try {
    const subscription = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription();
    if (!subscription) return;
    await fetch("/api/events?action=push-unsubscribe", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) }).catch(() => undefined);
    await subscription.unsubscribe();
  } catch { /* אין רישום פעיל */ }
}

// ───────────── בדיקה תקופתית ─────────────

const SEEN = "voicemaster_seen_events";
/** בודק תשובות מהניהול ועדכונים חדשים. בפעם הראשונה רק זוכר מה כבר קיים. */
export async function checkServer(userId: string | null, admin = false): Promise<void> {
  const seen = load<Record<string, string[]>>(SEEN, {});
  const look = async (slot: string, url: string, pick: (data: any) => Array<{ key: string; notice: Parameters<typeof notify>[0] }>) => {
    try {
      const response = await fetch(url, { credentials: "same-origin" });
      if (!response.ok) return;
      const found = pick(await response.json()), known = seen[slot];
      if (known) found.filter((f) => !known.includes(f.key)).slice(0, 3).forEach((f) => notify({ ...f.notice, key: `${slot}:${f.key}` }));
      seen[slot] = found.map((f) => f.key).slice(0, 100);
    } catch { /* אין חיבור, ננסה בפעם הבאה */ }
  };
  await Promise.all([
    look("updates", "/api/updates", (d) => (d.topics || []).map((u: any) => ({ key: String(u.id), notice: { type: "update", title: `עדכון חדש: ${u.title}`, href: "/updates" } }))),
    admin && userId ? look(`inbox:${userId}`, "/api/contact", (d) => (d.contacts || []).filter((c: any) => c.userId !== userId && !c.adminReply).map((c: any) => ({ key: String(c.id), notice: { type: "admin", title: `פנייה חדשה מאת ${c.username}`, body: c.subject || c.body, href: "/admin" } }))) : undefined,
    userId ? look(`contact:${userId}`, "/api/contact", (d) => (d.contacts || []).filter((c: any) => c.adminReply && c.userId === userId).map((c: any) => ({ key: `${c.id}:${c.repliedAt ?? ""}`, notice: { type: "admin", title: "התקבלה תשובה מהניהול", body: c.adminReply, href: "/contact" } }))) : undefined,
  ]);
  store(SEEN, { ...load<Record<string, string[]>>(SEEN, {}), ...seen });
}
