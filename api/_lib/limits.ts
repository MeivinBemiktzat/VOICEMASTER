/** הגבלת ניסיונות סיסמה. נספרת לפי חשבון וכתובת רשת יחד, כדי שזר לא יוכל לנעול משתמש אחר בחוץ. */
import { createHash } from "node:crypto";
import { getJson, putJson, removeObject } from "./storage.js";

const MAX = 10, WINDOW = 15 * 60_000;
interface Attempts { count: number; first: number }
const keyFor = (req: any, account: string) => {
  const ip = String(req.headers?.["x-real-ip"] || req.headers?.["x-forwarded-for"] || "").split(",")[0].trim();
  return `_system/limits/${createHash("sha256").update(`${account}|${ip}`).digest("hex").slice(0, 40)}.json`;
};
/** כמה דקות נותר להמתין. 0 = אפשר לנסות. */
export async function waitMinutes(req: any, account: string, now = Date.now()): Promise<number> {
  const saved = await getJson<Attempts>(keyFor(req, account)).catch(() => null);
  return saved && saved.count >= MAX && now - saved.first < WINDOW ? Math.ceil((WINDOW - (now - saved.first)) / 60_000) : 0;
}
export async function failedAttempt(req: any, account: string, now = Date.now()) {
  const key = keyFor(req, account), saved = await getJson<Attempts>(key).catch(() => null);
  await putJson(key, saved && now - saved.first < WINDOW ? { ...saved, count: saved.count + 1 } : { count: 1, first: now }).catch(() => undefined);
}
export async function clearAttempts(req: any, account: string) {
  const key = keyFor(req, account);
  if (await getJson(key).catch(() => null)) await removeObject(key).catch(() => undefined);
}
