/**
 * מד שימוש: סופר בקשות לכל מפתח ומודל, לומד את המכסה מהתשובות של הספקים,
 * ומאפשר להתריע לפני שהמכסה נגמרת ולהעריך זמן ועלות.
 */
import { ApiCallError } from "./geminiClient";

export type Provider = "gemini" | "elevenlabs" | "groq" | "device";
export type UsageKind = "narration" | "podcast" | "text" | "agent" | "transcribe" | "music" | "sound" | "voice" | "check" | "page" | "export" | "phone" | "app";
export interface UsageEvent {
  kind: UsageKind; provider: Provider; model: string; ok: boolean; ms: number;
  /** סוג השגיאה בלבד. תוכן והודעות אינם נשלחים */
  error?: string;
  chars?: number; seconds?: number; tokensIn?: number; tokensOut?: number; cost?: number; cached?: boolean;
}

const STORE = "voicemaster_usage_v1", SPEED = "voicemaster_speed_v1", BUDGET = "voicemaster_daily_budget";
interface Meter { day: string; count: number; /** מכסה יומית שנלמדה מהודעת הספק */ limit?: number; learnedAt?: number; exhausted?: boolean }
type Meters = Record<string, Meter>;
const load = <T,>(key: string, fallback: T): T => { try { return (JSON.parse(localStorage.getItem(key) || "null") as T) ?? fallback; } catch { return fallback; } };
const save = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* אחסון מלא או חסום */ } };

/** טביעה קצרה של המפתח, כדי שלא יישמר עותק שלו לצד המונים. */
export function keyMark(key: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}
/** המכסה היומית של Google מתחדשת בחצות לפי שעון החוף המערבי. */
export const quotaDay = (now = Date.now()) => new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
export function quotaResetIn(now = Date.now()): number {
  const [h, m] = new Date(now).toLocaleTimeString("en-GB", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit" }).split(":").map(Number);
  return ((24 * 60) - (h % 24) * 60 - m) * 60_000;
}

const listeners = new Set<() => void>();
let version = 0;
export const usageVersion = () => version;
export const onUsage = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const changed = () => { version++; listeners.forEach((l) => l()); };

function update(slot: string, change: (meter: Meter) => void) {
  const all = load<Meters>(STORE, {}), day = quotaDay();
  const meter = all[slot]?.day === day ? all[slot] : { day, count: 0, limit: all[slot]?.limit, learnedAt: all[slot]?.learnedAt };
  change(meter);
  all[slot] = meter;
  // מכסה שנלמדה נשמרת חודש. מונים ישנים יותר נמחקים.
  for (const [k, m] of Object.entries(all)) if (m.day !== day && (!m.limit || Date.now() - (m.learnedAt ?? 0) > 30 * 86_400_000)) delete all[k];
  save(STORE, all); changed();
}
const slotOf = (model: string, key: string) => `${model}|${keyMark(key)}`;
export const countRequest = (model: string, key: string) => update(slotOf(model, key), (m) => { m.count++; if (m.limit && m.count > m.limit) m.limit = m.count; });
/** Google מדווחת על גובה המכסה רק בהודעת החריגה. ההודעה הזו מלמדת מתי להתריע בפעם הבאה. */
export const learnLimit = (model: string, key: string, limit?: number) => update(slotOf(model, key), (m) => {
  m.exhausted = true; m.limit = limit && limit > 0 ? limit : Math.max(m.count, 1); m.learnedAt = Date.now(); m.count = Math.max(m.count, m.limit);
});

export const getBudget = () => { const n = Number(load<number>(BUDGET, 0)); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
export const setBudget = (value: number) => { save(BUDGET, Math.max(0, Math.round(value) || 0)); changed(); };

export interface QuotaState { used: number; limit: number; remaining: number; exhausted: boolean; source: "learned" | "budget" | "provider" }
/** מצב המכסה היומית בכל המפתחות יחד. null: עדיין אין לפי מה להעריך. */
export function quotaState(model: string, keys: string[]): QuotaState | null {
  const all = load<Meters>(STORE, {}), day = quotaDay(), budget = getBudget();
  const meters = [...new Set(keys.filter(Boolean))].map((k) => { const m = all[slotOf(model, k)]; return m?.day === day ? m : { day, count: 0, limit: m?.limit }; });
  if (!meters.length) return null;
  const learned = meters.every((m) => m.limit);
  if (!learned && !budget) return null;
  const limit = learned ? meters.reduce((n, m) => n + m.limit!, 0) : budget * meters.length, used = meters.reduce((n, m) => n + m.count, 0);
  return { used, limit, remaining: Math.max(0, limit - used), exhausted: meters.every((m) => m.exhausted) || used >= limit, source: learned ? "learned" : "budget" };
}
export const usedToday = (model: string, keys: string[]) => { const all = load<Meters>(STORE, {}), day = quotaDay(); return [...new Set(keys)].reduce((n, k) => { const m = all[slotOf(model, k)]; return n + (m?.day === day ? m.count : 0); }, 0); };

// ───────────── עלות ─────────────

/** דולר למיליון טוקנים: קלט, פלט. לפי ai.google.dev/gemini-api/docs/pricing (דצמבר 2026). */
const PRICES: Array<[RegExp, (now: Date) => [number, number]]> = [
  [/^gemini-3\.8-flash-tts/, (d) => (d >= new Date("2027-01-01") ? [1, 18] : [0.5, 9])],
  [/^gemini-3\.8-flash-lite-tts/, (d) => (d >= new Date("2027-01-01") ? [1, 12] : [0.5, 6])],
  [/^gemini-3\.1-flash-tts/, () => [1, 20]],
  [/^gemini-transcribe-1/, () => [1.25, 7.5]],
  [/^gemini-3\.5-flash-lite/, () => [0.3, 2.5]],
];
export function tokenCost(model: string, input: number, output: number): number | undefined {
  const price = PRICES.find(([p]) => p.test(model))?.[1](new Date());
  return price && (input * price[0] + output * price[1]) / 1e6;
}
/** Google מחייבת 25 טוקנים לשנייה של אודיו שהופק. */
export const speechCost = (model: string, letters: number, seconds: number) => tokenCost(model, letters / 1.6, seconds * 25);

// ───────────── זמן יצירה ─────────────

interface Speed { /** מילישניות לאות, בעבודה טורית אחת */ perLetter: number; overhead: number; samples: number }
const DEFAULT_SPEED: Record<Provider, Speed> = {
  gemini: { perLetter: 26, overhead: 2500, samples: 0 }, elevenlabs: { perLetter: 14, overhead: 1200, samples: 0 }, groq: { perLetter: 1, overhead: 800, samples: 0 }, device: { perLetter: 1, overhead: 800, samples: 0 },
};
export function learnSpeed(provider: Provider, model: string, letters: number, ms: number) {
  if (letters < 20 || ms < 200) return;
  const all = load<Record<string, Speed>>(SPEED, {}), old = all[model] ?? DEFAULT_SPEED[provider], weight = old.samples ? 0.25 : 0.7;
  const measured = Math.min(400, Math.max(1, (ms - old.overhead) / letters));
  all[model] = { perLetter: old.perLetter * (1 - weight) + measured * weight, overhead: old.overhead, samples: old.samples + 1 };
  save(SPEED, all); changed();
}
/** הערכת זמן היצירה לפי הקצב שנמדד בהפקות קודמות במכשיר הזה. */
export function estimateMs(provider: Provider, model: string, units: number[], parallel = 2): number {
  const speed = load<Record<string, Speed>>(SPEED, {})[model] ?? DEFAULT_SPEED[provider], lanes = new Array(Math.max(1, Math.min(parallel, units.length))).fill(0) as number[];
  for (const letters of units) { const i = lanes.indexOf(Math.min(...lanes)); lanes[i] += speed.overhead + letters * speed.perLetter; }
  return Math.max(...lanes);
}

// ───────────── נתוני שימוש לממשק הניהול ─────────────
// נשלחים רק ממשתמש מחובר שלא כיבה זאת, משויכים לחשבון שלו, ומכילים מספרים בלבד.

const SHARE = "voicemaster_share_usage", LOCAL = "voicemaster_usage_log";
export const sharesUsage = () => { try { return localStorage.getItem(SHARE) !== "false"; } catch { return false; } };
export const setSharesUsage = (value: boolean) => { save(SHARE, value); if (!value) queue = []; changed(); };
let queue: UsageEvent[] = [], timer: ReturnType<typeof setTimeout> | undefined, signedIn = false;
export const setUsageAccount = (value: boolean) => { signedIn = value; if (!value) queue = []; };

export interface LocalUsage { events: number; cost: number; seconds: number; chars: number; cached: number; errors: number; byModel: Record<string, number> }
export const localUsage = (month = new Date().toISOString().slice(0, 7)): LocalUsage => load<Record<string, LocalUsage>>(LOCAL, {})[month] ?? { events: 0, cost: 0, seconds: 0, chars: 0, cached: 0, errors: 0, byModel: {} };

export function flushUsage(leaving = false) {
  clearTimeout(timer); timer = undefined;
  if (!queue.length || !signedIn || !sharesUsage()) return;
  const body = JSON.stringify({ events: queue.splice(0, 100) });
  if (leaving && navigator.sendBeacon?.("/api/events", new Blob([body], { type: "application/json" }))) return;
  void fetch("/api/events", { method: "POST", credentials: "same-origin", keepalive: true, headers: { "Content-Type": "application/json" }, body }).catch(() => undefined);
}
export function recordEvent(event: UsageEvent) {
  const month = new Date().toISOString().slice(0, 7), sum = localUsage(month);
  sum.events++; sum.cost += event.cost ?? 0; sum.seconds += event.seconds ?? 0; sum.chars += event.chars ?? 0; sum.cached += event.cached ? 1 : 0; sum.errors += event.ok ? 0 : 1; sum.byModel[event.model] = (sum.byModel[event.model] ?? 0) + 1;
  save(LOCAL, { [month]: sum }); changed();
  enqueue(event);
}
function enqueue(event: UsageEvent) {
  if (!signedIn || !sharesUsage()) return;
  queue.push(event);
  if (queue.length >= 40) flushUsage(); else timer ??= setTimeout(() => flushUsage(), 30_000);
}
/** צפייה בעמוד ותקלה באתר: לסטטיסטיקה בלבד, בלי להיספר בשימוש האישי. */
export const trackPage = (path: string) => enqueue({ kind: "page", provider: "device", model: path.replace(/[^\w/-]/g, "").slice(0, 60) || "/", ok: true, ms: 0 });
let crashes = 0;
export const trackCrash = (page: string) => { if (++crashes <= 5) enqueue({ kind: "app", provider: "device", model: page.replace(/[^\w/-]/g, "").slice(0, 60) || "/", ok: false, ms: 0, error: "crash" }); };
if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("pagehide", () => flushUsage(true));

/** מודד פעולה ומדווח עליה, גם כשהיא נכשלת. ביטול של המשתמש אינו שגיאה. */
export async function measured<T>(base: Pick<UsageEvent, "kind" | "provider" | "model">, task: () => Promise<T>, details: (result: T) => Partial<UsageEvent> = () => ({})): Promise<T> {
  const started = performance.now();
  try {
    const result = await task();
    recordEvent({ ...base, ok: true, ms: Math.round(performance.now() - started), ...details(result) });
    return result;
  } catch (error) {
    const kind = error instanceof ApiCallError ? error.kind : "other";
    if (kind !== "aborted" && !(error instanceof DOMException && error.name === "AbortError")) recordEvent({ ...base, ok: false, ms: Math.round(performance.now() - started), error: kind });
    throw error;
  }
}
