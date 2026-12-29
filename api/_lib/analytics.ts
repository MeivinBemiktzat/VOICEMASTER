/** נתוני שימוש: אימות מה שהדפדפן שולח, וסיכום יומי. אין כאן טקסטים, מפתחות או הודעות שגיאה, אלא מספרים בלבד. */
import { randomUUID } from "node:crypto";
import { getJson, listKeys, putJson, removeObject, today } from "./storage.js";

const KINDS = new Set(["narration", "podcast", "text", "agent", "transcribe", "music", "sound", "voice", "check", "page", "export", "phone", "app"]);
const PROVIDERS = new Set(["gemini", "elevenlabs", "groq", "device"]);
const ERRORS = new Set(["auth", "quota", "model", "server", "network", "request", "output", "nokey", "crash", "other"]);
export interface CleanEvent { kind: string; provider: string; model: string; ok: boolean; ms: number; error?: string; chars: number; seconds: number; tokensIn: number; tokensOut: number; cost: number; cached: boolean; at: number }

const number = (value: unknown, max: number) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.min(max, n) : 0; };
export function cleanEvents(input: unknown, now = Date.now()): CleanEvent[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 100).flatMap((e: any): CleanEvent[] => {
    if (!e || !KINDS.has(e.kind) || !PROVIDERS.has(e.provider) || typeof e.model !== "string" || !/^[\w./:@-]{1,80}$/.test(e.model)) return [];
    const ok = e.ok === true;
    return [{ kind: e.kind, provider: e.provider, model: e.model, ok, ms: number(e.ms, 3_600_000), ...(ok ? {} : { error: ERRORS.has(e.error) ? e.error : "other" }), chars: number(e.chars, 1e6), seconds: number(e.seconds, 36_000), tokensIn: number(e.tokensIn, 1e7), tokensOut: number(e.tokensOut, 1e7), cost: number(e.cost, 100), cached: e.cached === true, at: now }];
  });
}

/** גבולות הדליים של זמני התגובה, במילישניות. מאפשרים לחשב חציון ואחוזון 95 גם אחרי סיכום. */
export const BUCKETS = [250, 500, 1000, 2000, 3000, 5000, 8000, 12_000, 20_000, 30_000, 60_000, 120_000, 300_000, Infinity];
export interface Sum { n: number; errors: number; cost: number; seconds: number; chars: number; tokensIn: number; tokensOut: number; cached: number; ms: number[] }
export interface Day { day: string; total: Sum; kinds: Record<string, Sum>; models: Record<string, Sum>; users: Record<string, Sum & { last: number }>; errors: Record<string, number>; pages: Record<string, number>; hours: number[] }
const sum = (): Sum => ({ n: 0, errors: 0, cost: 0, seconds: 0, chars: 0, tokensIn: 0, tokensOut: 0, cached: 0, ms: BUCKETS.map(() => 0) });
export const emptyDay = (day: string): Day => ({ day, total: sum(), kinds: {}, models: {}, users: {}, errors: {}, pages: {}, hours: new Array(24).fill(0) });
function add(to: Sum, e: CleanEvent) {
  to.n++; if (!e.ok) to.errors++; if (e.cached) to.cached++;
  for (const key of ["cost", "seconds", "chars", "tokensIn", "tokensOut"] as const) to[key] += e[key];
  if (e.ok && e.ms && !e.cached) to.ms[BUCKETS.findIndex((b) => e.ms <= b)]++;
}
const hourOf = (at: number) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", hourCycle: "h23" }).format(at)) % 24;
export function addEvents(day: Day, userId: string, events: CleanEvent[]): Day {
  for (const e of events) {
    const user = (day.users[userId] ??= { ...sum(), last: 0 });
    user.last = Math.max(user.last, e.at); day.hours[hourOf(e.at)]++;
    // צפייה בעמוד ותקלה באתר אינן הפקה, ולכן נספרות בנפרד.
    if (e.kind === "page") { day.pages[e.model] = (day.pages[e.model] ?? 0) + 1; continue; }
    if (!e.ok) { const key = `${e.kind}|${e.provider}|${e.error}`; day.errors[key] = (day.errors[key] ?? 0) + 1; }
    if (e.kind === "app") continue;
    add(day.total, e); add((day.kinds[e.kind] ??= sum()), e); add((day.models[`${e.provider}|${e.model}`] ??= sum()), e); add(user, e);
  }
  return day;
}
export function mergeSum(a: Sum, b: Sum): Sum { return { ...a, ...Object.fromEntries((["n", "errors", "cost", "seconds", "chars", "tokensIn", "tokensOut", "cached"] as const).map((k) => [k, a[k] + (b[k] || 0)])), ms: a.ms.map((v, i) => v + (b.ms?.[i] || 0)) }; }
/** אחוזון מתוך הדליים, בקירוב לינארי בתוך הדלי. */
export function percentile(ms: number[], p: number): number | null {
  const all = ms.reduce((a, b) => a + b, 0);
  if (!all) return null;
  let left = all * p;
  for (let i = 0; i < ms.length; i++) {
    if (ms[i] && left <= ms[i]) { const low = i ? BUCKETS[i - 1] : 0, high = Number.isFinite(BUCKETS[i]) ? BUCKETS[i] : low * 2; return Math.round(low + (high - low) * (left / ms[i])); }
    left -= ms[i];
  }
  return null;
}

const RAW = "_system/events/raw/", DAILY = "_system/events/daily/";
/** כל דיווח נשמר בקובץ משלו, ולכן שני משתמשים שמדווחים יחד לא דורסים זה את זה. */
export const storeEvents = (userId: string, events: CleanEvent[]) => putJson(`${RAW}${today()}/${Date.now()}-${randomUUID().slice(0, 8)}.json`, { userId, events });

async function inBatches<T, R>(items: T[], size: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(task))));
  return out;
}
async function readDay(day: string, isToday: boolean): Promise<Day | null> {
  const dailyKey = `${DAILY}${day}.json`, done = isToday ? null : await getJson<Day>(dailyKey);
  if (done) return done;
  const keys = await listKeys(`${RAW}${day}/`);
  if (!keys.length) return null;
  const sumDay = emptyDay(day);
  for (const batch of await inBatches(keys, 25, (key) => getJson<{ userId: string; events: CleanEvent[] }>(key))) if (batch) addEvents(sumDay, batch.userId, batch.events ?? []);
  if (isToday) return sumDay;
  // יום שהסתיים מסוכם פעם אחת. אם בקשה אחרת כבר סיכמה, הסיכום שלה קובע.
  const other = await getJson<Day>(dailyKey);
  if (other) return other;
  await putJson(dailyKey, sumDay);
  await inBatches(keys, 25, (key) => removeObject(key).catch(() => undefined));
  return sumDay;
}
export function lastDays(count: number, end = today()): string[] { const base = Date.parse(`${end}T12:00:00Z`); return Array.from({ length: count }, (_, i) => new Date(base - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10)); }

export async function report(days: number) {
  const list = lastDays(days), now = today(), loaded = await inBatches(list, 10, (day) => readDay(day, day === now));
  const all = emptyDay("all"), into = (to: Record<string, Sum>, from: Record<string, Sum>) => { for (const [k, v] of Object.entries(from)) to[k] = mergeSum(to[k] ?? sum(), v); };
  const users: Record<string, Sum & { last: number; days: number }> = {};
  for (const d of loaded) {
    if (!d) continue;
    all.total = mergeSum(all.total, d.total); into(all.kinds, d.kinds); into(all.models, d.models);
    for (const [k, v] of Object.entries(d.users)) users[k] = { ...mergeSum(users[k] ?? sum(), v), last: Math.max(users[k]?.last ?? 0, v.last), days: (users[k]?.days ?? 0) + 1 };
    for (const [k, v] of Object.entries(d.errors)) all.errors[k] = (all.errors[k] ?? 0) + v;
    for (const [k, v] of Object.entries(d.pages ?? {})) all.pages[k] = (all.pages[k] ?? 0) + v;
    d.hours.forEach((v, i) => { all.hours[i] += v; });
  }
  const show = ({ ms, ...s }: Sum) => ({ ...s, cost: Math.round(s.cost * 1e4) / 1e4, seconds: Math.round(s.seconds), p50: percentile(ms, 0.5), p95: percentile(ms, 0.95) }), shown = (group: Record<string, Sum>) => Object.entries(group).map(([key, s]) => ({ key, ...show(s) })).sort((a, b) => b.n - a.n);
  return {
    days: list.map((day, i) => { const d = loaded[i]; return { day, n: d?.total.n ?? 0, errors: d?.total.errors ?? 0, cost: Math.round((d?.total.cost ?? 0) * 1e4) / 1e4, seconds: Math.round(d?.total.seconds ?? 0), chars: d?.total.chars ?? 0, users: d ? Object.keys(d.users).length : 0, narration: d?.kinds.narration?.n ?? 0, podcast: d?.kinds.podcast?.n ?? 0, agent: d?.kinds.agent?.n ?? 0 }; }),
    total: show(all.total), kinds: shown(all.kinds), models: shown(all.models), hours: all.hours,
    errors: Object.entries(all.errors).map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n), pages: Object.entries(all.pages).map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n),
    users: Object.entries(users).map(([userId, { last, days: active, ...s }]) => ({ userId, last, days: active, ...show(s) })).sort((a, b) => b.n - a.n),
  };
}
