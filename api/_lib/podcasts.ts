/**
 * רישום הפודקאסטים לממשק הניהול: פרטי הפקה בלבד, בלי התסריט ובלי ההקלטה.
 * לכל משתמש קובץ משלו, ולכן משתמשים שמפיקים יחד לא דורסים זה את זה. רישום חוזר של אותו פודקאסט אינו מכפיל אותו.
 */
import { redact } from "./feedback.js";
import { getJson, listKeys, putJson } from "./storage.js";

export interface PodcastRecord {
  id: string; createdAt: number; duration: number; provider: "gemini" | "elevenlabs"; characters: number;
  title?: string; model?: string; voices?: string[]; style?: string; turns?: number; cost?: number;
}
const PREFIX = "_system/podcasts/", MAX = 2000, BATCH = 100;
const key = (userId: string) => `${PREFIX}${userId}.json`;
const text = (value: unknown, max: number) => (typeof value === "string" ? redact(value).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "") || undefined;
const number = (value: unknown, max: number) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.min(max, n) : 0; };

export function cleanPodcasts(input: unknown, now = Date.now()): PodcastRecord[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, BATCH).flatMap((p: any): PodcastRecord[] => {
    if (!p || typeof p.id !== "string" || !/^[\w-]{8,64}$/.test(p.id) || !["gemini", "elevenlabs"].includes(p.provider)) return [];
    const at = Number(p.createdAt), voices = Array.isArray(p.voices) ? p.voices.slice(0, 4).map((v: unknown) => text(v, 60)).filter((v: unknown): v is string => !!v) : [];
    const record: PodcastRecord = { id: p.id, createdAt: Number.isFinite(at) && at > 1.6e12 && at <= now ? Math.floor(at) : now, duration: Math.round(number(p.duration, 36_000)), provider: p.provider, characters: Math.floor(number(p.characters, 1e6)) };
    const title = text(p.title, 80), model = text(p.model, 80), style = text(p.style, 60), turns = Math.floor(number(p.turns, 5000)), cost = number(p.cost, 100);
    return [{ ...record, ...(title ? { title } : {}), ...(model ? { model } : {}), ...(voices.length ? { voices } : {}), ...(style ? { style } : {}), ...(turns ? { turns } : {}), ...(cost ? { cost } : {}) }];
  });
}

/** מחזיר כמה רשומות היו חדשות. */
export async function storePodcasts(userId: string, records: PodcastRecord[]): Promise<number> {
  if (!records.length) return 0;
  const saved = (await getJson<PodcastRecord[]>(key(userId))) || [], known = new Set(saved.map((p) => p.id));
  const fresh = records.filter((p) => !known.has(p.id) && !!known.add(p.id));
  if (fresh.length) await putJson(key(userId), [...saved, ...fresh].sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX));
  return fresh.length;
}

export async function listPodcasts(): Promise<Array<PodcastRecord & { userId: string }>> {
  const keys = (await listKeys(PREFIX)).filter((k) => k.endsWith(".json")), all: Array<PodcastRecord & { userId: string }> = [];
  for (let i = 0; i < keys.length; i += 25) {
    const part = await Promise.all(keys.slice(i, i + 25).map(async (k) => ({ userId: k.slice(PREFIX.length, -5), list: await getJson<PodcastRecord[]>(k) })));
    for (const { userId, list } of part) for (const p of list ?? []) all.push({ ...p, userId });
  }
  return all.sort((a, b) => b.createdAt - a.createdAt);
}
