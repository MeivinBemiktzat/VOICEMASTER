/** דיווח על פודקאסטים שהופקו, לממשק הניהול: פרטי הפקה בלבד. התסריט וההקלטה נשארים בדפדפן. */
import type { Track } from "./types";
import { LOCAL_OWNER } from "./localTracks";
import { knownVoiceName } from "./elevenlabs";
import { providerOf } from "./speech";
import { sharesUsage, speechCost } from "./usage";

type Podcast = Pick<Track, "id" | "createdAt" | "duration" | "voice" | "sourceText" | "model" | "style" | "title">;
/** מיום זה הכותרת נשמרת גם בשרת, והדבר כתוב בעמוד האודות. פודקאסטים קודמים נרשמים בלי כותרת. */
export const TITLES_SINCE = Date.UTC(2026, 11, 30);
const keyOf = (owner: string) => `voicemaster_podcasts_sent_${owner}`;
const sentIds = (owner: string): string[] => { try { const v = JSON.parse(localStorage.getItem(keyOf(owner)) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
export function markSent(owner: string, ids: string[]) { try { localStorage.setItem(keyOf(owner), JSON.stringify([...new Set([...ids, ...sentIds(owner)])].slice(0, 3000))); } catch { /* אין מקום: הרישום הבא ינסה שוב, והשרת לא יכפיל */ } }

/** מי שכיבה את שיתוף הנתונים נרשם עם תאריך, אורך, ספק ומספר תווים בלבד. */
export function podcastRecord(track: Podcast, detailed = sharesUsage()) {
  const voices = track.voice.split(" / ").filter(Boolean), characters = track.sourceText?.length ?? 0, duration = track.duration ?? 0, provider = providerOf(voices[0] ?? "");
  const base = { id: track.id, createdAt: track.createdAt, duration, provider, characters };
  if (!detailed) return base;
  return {
    ...base, model: track.model, voices: voices.map((v) => (v.startsWith("el:") && knownVoiceName(v)) || v.replace(/^el:/, "")), style: track.style, turns: track.sourceText?.match(/^[^:\n]{1,40}:/gm)?.length,
    cost: provider === "gemini" && track.model ? speechCost(track.model, characters, duration) : undefined, ...(track.createdAt >= TITLES_SINCE ? { title: track.title } : {}),
  };
}

/** משלים רישום של פודקאסטים שעוד לא נרשמו: כאלה שהופקו קודם, או שהדיווח עליהם נכשל. */
export async function sendMissing(owner: string, tracks: Array<Podcast & Pick<Track, "kind">>) {
  if (owner === LOCAL_OWNER || !sharesUsage()) return;
  const sent = new Set(sentIds(owner)), missing = tracks.filter((t) => t.kind === "podcast" && !sent.has(t.id));
  for (let i = 0; i < missing.length; i += 100) {
    const part = missing.slice(i, i + 100);
    const response = await fetch("/api/voiceovers", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "podcasts", podcasts: part.map((t) => podcastRecord(t, true)) }) });
    if (!response.ok) return;
    if ((await response.json().catch(() => null))?.ok) markSent(owner, part.map((t) => t.id));
  }
}
