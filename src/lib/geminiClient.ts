import type { ApiCallOptions } from "./types";
import { countRequest, learnLimit, type UsageKind } from "./usage";

const BASE = "https://generativelanguage.googleapis.com/v1beta/";

export type ApiErrorKind = "auth" | "quota" | "model" | "server" | "network" | "request" | "output" | "aborted" | "nokey";

export class ApiCallError extends Error {
  status?: number;
  userMessage: string;
  kind: ApiErrorKind;
  constructor(message: string, userMessage: string, status?: number, kind: ApiErrorKind = "request") {
    super(message);
    this.name = "ApiCallError";
    this.userMessage = userMessage;
    this.status = status;
    this.kind = kind;
  }
}

export const abortedError = () => new ApiCallError("Aborted", "הפעולה בוטלה.", undefined, "aborted");

export function getHebrewApiError(status?: number, serverMessage = ""): string {
  if (status === 400) return "Google דחתה את הבקשה. בדקו את הטקסט, הקול והמודל שנבחרו.";
  if (status === 401 || status === 403) return "מפתח ה-API אינו תקין או שאין לו הרשאה למודל הזה. אפשר להחליף מפתח בהגדרות.";
  if (status === 404) return "המודל שנבחר אינו זמין למפתח הזה. בחרו מודל אחר בהגדרות.";
  if (status === 429) return "הגעתם למגבלת השימוש של Google. נסו שוב מאוחר יותר, הוסיפו מפתח נוסף בהגדרות או עברו לספק אחר.";
  if (status && status >= 500) return "שירות Gemini עמוס או אינו זמין כרגע. נסו שוב בעוד כמה דקות.";
  return serverMessage ? "אירעה שגיאה בתקשורת עם Gemini." : "לא ניתן להתחבר ל-Gemini. בדקו את החיבור לאינטרנט.";
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortedError());
    const onAbort = () => { clearTimeout(timer); reject(abortedError()); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** מפתח + מודל ← הזמן שבו מותר לנסות שוב */
const cooldowns = new Map<string, { until: number; error: ApiCallError }>();
export const resetCooldowns = () => cooldowns.clear();

interface Failure { error: ApiCallError; retryAfter?: number; /** נגמרה המכסה היומית, ואם Google ציינה: מה גובהה */ daily?: { limit?: number } }

function classify(status: number, data: any): Failure {
  const message = String(data?.error?.message || `HTTP ${status}`);
  const make = (kind: ApiErrorKind, text = getHebrewApiError(status, message)) => new ApiCallError(message, text, status, kind);
  // Google מחזירה 400 (ולא 401) עבור מפתח שגוי.
  if (status === 401 || status === 403 || (status === 400 && /api[ _]key/i.test(message))) {
    return { error: make("auth", "מפתח ה-API אינו תקין או שאין לו הרשאה. בדקו אותו בהגדרות."), retryAfter: 600_000 };
  }
  if (status === 404) return { error: make("model") };
  if (status === 429) {
    const details: any[] = Array.isArray(data?.error?.details) ? data.error.details : [];
    const delay = parseFloat(details.find((d) => d?.retryDelay)?.retryDelay || /retry in ([\d.]+)s/i.exec(message)?.[1] || "");
    const violations = details.flatMap((d) => d?.violations || []);
    const perDay = violations.find((v: any) => /PerDay/i.test(String(v?.quotaId || ""))), daily = !!perDay;
    const none = violations.some((v: any) => String(v?.quotaValue) === "0") || /limit:\s*0\b/.test(message);
    if (none) return { error: make("model", "המודל שנבחר אינו כלול במכסה של המפתח הזה. בחרו מודל אחר בהגדרות."), retryAfter: 3_600_000 };
    return { error: make("quota"), retryAfter: daily ? 3_600_000 : (Number.isFinite(delay) ? delay * 1000 + 500 : 20_000), ...(daily ? { daily: { limit: /Requests/i.test(String(perDay.quotaId)) ? Number(perDay.quotaValue) || undefined : undefined } } : {}) };
  }
  if (status >= 500 || status === 408) return { error: make("server") };
  return { error: make("request") };
}

export interface RequestOptions extends ApiCallOptions {
  signal?: AbortSignal;
  onWait?: (seconds: number) => void;
  /** ניסיון יחיד, בלי המתנות. לבדיקות רשות. */
  once?: boolean;
  /** לסטטיסטיקת השימוש */
  kind?: UsageKind;
  onTokens?: (input: number, output: number) => void;
}

export function availableKeys(opts: ApiCallOptions): string[] {
  const keys = [...new Set([opts.currentApiKey, ...opts.savedApiKeys].map((k) => String(k || "").trim()).filter(Boolean))];
  if (!keys.length) throw new ApiCallError("Missing API Key", "לא הוגדר מפתח API. הוסיפו מפתח Gemini בהגדרות.", undefined, "nokey");
  return keys;
}

/**
 * בקשה אחת ל-Gemini עם החלפת מפתחות, המתנה לחידוש מכסה, ניסיון חוזר בתקלות זמניות
 * ומגבלת זמן. scope מפריד בין מכסות של מודלים שונים.
 */
export async function geminiRequest(
  path: string,
  init: { method?: "GET" | "POST" | "DELETE"; body?: unknown; scope: string; timeoutMs?: number },
  opts: RequestOptions
): Promise<any> {
  const keys = availableKeys(opts);
  const slot = (key: string) => `${init.scope}|${key}`;
  let last: ApiCallError | null = null;
  let waited = 0;
  for (let attempt = 0; attempt < 5; attempt++) {
    let transient = false;
    for (const key of keys) {
      const cooling = cooldowns.get(slot(key));
      if (cooling && cooling.until > Date.now()) { last ??= cooling.error; continue; }
      if (opts.signal?.aborted) throw abortedError();
      const controller = new AbortController();
      const abort = () => controller.abort();
      opts.signal?.addEventListener("abort", abort, { once: true });
      const timer = setTimeout(abort, init.timeoutMs ?? 60_000);
      try {
        const response = await fetch(BASE + path, {
          method: init.method || "POST",
          headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), "x-goog-api-key": key },
          body: init.body ? JSON.stringify(init.body) : undefined,
          signal: controller.signal,
        });
        const text = await response.text();
        let data: any = null;
        try { data = text ? JSON.parse(text) : null; } catch { /* מטופל מיד בהמשך */ }
        if (response.ok) {
          if (init.method === "DELETE") return data ?? {};
          if (data) { if ((init.method || "POST") === "POST") countRequest(init.scope, key); return data; }
          last = new ApiCallError("Invalid JSON from Gemini", "התקבלה תשובה חלקית מ-Gemini.", response.status, "server");
          transient = true;
          continue;
        }
        const failure = classify(response.status, data);
        last = failure.error;
        if (failure.daily) learnLimit(init.scope, key, failure.daily.limit);
        if (failure.retryAfter) { cooldowns.set(slot(key), { until: Date.now() + failure.retryAfter, error: failure.error }); continue; }
        if (failure.error.kind === "server") { transient = true; continue; }
        throw failure.error;
      } catch (error) {
        if (error instanceof ApiCallError) throw error;
        if (opts.signal?.aborted) throw abortedError();
        last = new ApiCallError(String((error as Error)?.message || error),
          controller.signal.aborted ? "Gemini לא השיב בזמן." : getHebrewApiError(), undefined, "network");
        transient = true;
      } finally {
        clearTimeout(timer);
        opts.signal?.removeEventListener("abort", abort);
      }
    }
    if (opts.once) break;
    if (transient) {
      if (attempt >= 3) break;
      await sleep(900 * 2 ** attempt + Math.random() * 400, opts.signal);
      continue;
    }
    // כל המפתחות בהמתנה: ממתינים רק אם החידוש קרוב.
    const wait = Math.min(...keys.map((k) => cooldowns.get(slot(k))?.until ?? 0)) - Date.now();
    if (last && last.kind !== "quota") break;
    if (wait > 65_000 || waited + wait > 180_000) break;
    waited += Math.max(0, wait);
    opts.onWait?.(Math.ceil(wait / 1000));
    await sleep(Math.max(250, wait), opts.signal);
  }
  throw last || new ApiCallError("Quota cooldown", getHebrewApiError(429), 429, "quota");
}
