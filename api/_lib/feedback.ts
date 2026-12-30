/** משוב על תשובות הסוכן. לכל משוב קובץ משלו, ושינוי של אותו משוב מחליף אותו במקום להכפיל. */
import { getJson, listKeys, putJson, removeObject } from "./storage.js";

export const REASONS = ["לא מדויק", "לא הבין אותי", "פעל לא נכון", "ארוך מדי", "קצר מדי", "ניסוח לא מתאים"];
export interface Feedback { id: string; userId: string; value: "up" | "down"; reasons?: string[]; note?: string; question?: string; answer?: string; tools?: string[]; model?: string; at: number }
const PREFIX = "_system/feedback/", SHOWN = 1000;
const keyOf = (userId: string, id: string) => `${PREFIX}${userId}/${id}.json`;

/** מפתחות וסיסמאות שהודבקו בטעות בשיחה אינם נשמרים. */
export const redact = (text: string) => text
  .replace(/\b(?:AIza[\w-]{20,}|AQ\.[\w-]{20,}|gsk_\w{16,}|sk[-_][\w-]{16,}|GOCSPX-[\w-]{10,}|eyJ[\w-]{10,}\.[\w-]+\.[\w-]+)/g, "[הוסר]")
  .replace(/((?:סיסמ(?:ה|א|ת)|password|token|secret|api[ _-]?key)[^\S\n]*(?:שלי|היא|הוא|is)?[^\S\n]*[:=]?[^\S\n]*)([^\s,.;]*\d[^\s,;]*)/gi, "$1[הוסר]");
const text = (value: unknown, max: number) => (typeof value === "string" ? redact(value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").slice(0, max * 2)).trim().slice(0, max) : "") || undefined;

export function cleanFeedback(input: any, userId: string, now = Date.now()): Feedback | null {
  if (!input || typeof input.id !== "string" || !/^[\w-]{8,64}$/.test(input.id) || !["up", "down"].includes(input.value)) return null;
  const reasons = Array.isArray(input.reasons) ? REASONS.filter((r) => input.reasons.includes(r)) : [], tools = Array.isArray(input.tools) ? input.tools.filter((t: unknown): t is string => typeof t === "string" && /^[\w-]{2,50}$/.test(t)).slice(0, 20) : [];
  const model = typeof input.model === "string" && /^[\w./:@-]{1,80}$/.test(input.model) ? input.model : undefined;
  const all = { note: text(input.note, 1000), question: text(input.question, 1200), answer: text(input.answer, 3000), model, reasons: reasons.length ? reasons : undefined, tools: tools.length ? [...new Set(tools)] : undefined };
  return { id: input.id, userId, value: input.value, at: now, ...Object.fromEntries(Object.entries(all).filter(([, v]) => v)) };
}
export const storeFeedback = (item: Feedback) => putJson(keyOf(item.userId, item.id), item);
export const removeFeedback = (userId: string, id: string) => (/^[\w-]{8,64}$/.test(id) ? removeObject(keyOf(userId, id)) : Promise.resolve());

export async function listFeedback(): Promise<{ total: number; items: Feedback[] }> {
  const keys = await listKeys(PREFIX), all: Feedback[] = [];
  for (let i = 0; i < keys.length; i += 25) for (const item of await Promise.all(keys.slice(i, i + 25).map((k) => getJson<Feedback>(k)))) if (item) all.push(item);
  all.sort((a, b) => b.at - a.at);
  return { total: all.length, items: all.slice(0, SHOWN) };
}
