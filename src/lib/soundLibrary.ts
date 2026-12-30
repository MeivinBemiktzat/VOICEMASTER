/** מאגר צלילים מוקלטים ומנגינות, ברישיון CC0. הקבצים ב-public/sounds, והקטלוג נטען רק כשצריך אותו. */
import { useEffect, useState, useSyncExternalStore } from "react";

export interface Sound { id: string; name: string; cat: SoundCategory; seconds: number; /** השם במקור */ title: string; by: string; url: string; tags: string }
export const SOUND_CATEGORIES = {
  music: "מנגינות רקע", jingles: "פתיחים וסיומות", phone: "טלפון", alert: "התראות וצלצולים", ui: "צלילי ממשק", ambience: "אווירות רקע", nature: "טבע ומים", animals: "בעלי חיים", people: "אנשים וקהל",
  door: "דלתות ומנעולים", home: "בית ומטבח", office: "משרד וכתיבה", tools: "כלי עבודה", vehicles: "תחבורה", instruments: "כלי נגינה", fx: "מעברים ומכות",
} as const;
export type SoundCategory = keyof typeof SOUND_CATEGORIES;
/** מילים שמשתמשים מחפשים ואינן מופיעות בשמות עצמם. */
const ALSO: Partial<Record<SoundCategory, string>> = { music: "מוזיקה שיר רקע נעימה ניגון", jingles: "ג׳ינגל פתיח סיום אאוטרו אינטרו תרועה", phone: "צלצול שיחה חיוג סלולרי נייד", alert: "התראה הודעה פעמון אזעקה שעון מעורר", ambience: "אווירה רקע סביבה רחוב", fx: "אפקט מעבר ווש מכה פיצוץ", people: "קהל מחיאות כפיים צחוק צעדים", vehicles: "רכב מכונית אוטובוס רכבת מטוס", nature: "גשם רעם רוח ים גלים", ui: "כפתור לחיצה קליק שגיאה הצלחה" };

let loading: Promise<Sound[]> | undefined;
export function loadSounds(): Promise<Sound[]> {
  loading ??= import("../data/sounds.json").then((m) => (m.default as unknown as Array<[string, string, SoundCategory, number, string, string, string, string]>)
    .map(([id, name, cat, seconds, title, by, url, tags]) => ({ id, name, cat, seconds, title, by, url, tags })));
  loading.catch(() => { loading = undefined; });
  return loading;
}
export function useSounds(wanted = true): { sounds: Sound[]; failed: boolean } {
  const [state, set] = useState<{ sounds: Sound[]; failed: boolean }>({ sounds: [], failed: false });
  useEffect(() => { let on = true; if (wanted) loadSounds().then((sounds) => { if (on) set({ sounds, failed: false }); }, () => { if (on) set({ sounds: [], failed: true }); }); return () => { on = false; }; }, [wanted]);
  return state;
}
export const soundUrl = (id: string) => `/sounds/${encodeURIComponent(id)}.mp3`;
export async function soundBlob(id: string): Promise<Blob> {
  const response = await fetch(soundUrl(id)).catch(() => null);
  if (!response?.ok || !/audio|octet/.test(response.headers.get("content-type") ?? "")) throw new Error("הצליל לא נטען. בדקו את החיבור לאינטרנט ונסו שוב.");
  return new Blob([await response.arrayBuffer()], { type: "audio/mpeg" });
}

const plain = (v: string) => v.toLowerCase().replace(/[\u0591-\u05C7'"׳״.,-]/g, " ").replace(/\s+/g, " ").trim();
/** חיפוש לפי מילים: השם קודם, אחריו הקטגוריה והתיאור במקור. */
export function searchSounds(all: Sound[], query: string, cat?: SoundCategory): Sound[] {
  const pool = cat ? all.filter((s) => s.cat === cat) : all, words = plain(query).split(" ").filter(Boolean);
  if (!words.length) return pool;
  const score = (s: Sound) => {
    const name = plain(s.name), rest = plain(`${SOUND_CATEGORIES[s.cat]} ${ALSO[s.cat] ?? ""} ${s.title} ${s.tags}`);
    let total = name === words.join(" ") ? 6 : 0;
    for (const w of words) {
      const stem = w.length > 4 ? w.replace(/(ים|ות|ה)$/, "") : w, bare = w.length > 3 ? w.replace(/^[הובלמש]/, "") : w;
      if (name.split(" ").includes(w)) total += 4; else if (name.includes(w) || name.includes(stem) || name.includes(bare)) total += 3; else if (rest.includes(w) || rest.includes(bare)) total += 1; else return 0;
    }
    return total;
  };
  return pool.map((s) => [score(s), s] as const).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).map(([, s]) => s);
}
/** הצליל המתאים ביותר לתיאור חופשי. null: אין התאמה טובה. */
export async function findSound(query: string, cat?: SoundCategory): Promise<Sound | null> {
  const all = await loadSounds(), value = query.trim();
  const exact = all.find((s) => s.id === value) ?? all.find((s) => s.name === value && (!cat || s.cat === cat)) ?? searchSounds(all, value, cat)[0];
  if (exact) return exact;
  // תיאור ארוך, למשל "דלת עץ כבדה נפתחת": מספיק שרוב המילים יתאימו.
  const words = plain(value).split(" ").filter((w) => w.length > 2), hits = new Map<Sound, number>();
  for (const w of words) for (const s of searchSounds(all, w, cat)) hits.set(s, (hits.get(s) ?? 0) + (plain(s.name).includes(w) ? 2 : 1));
  const [best] = [...hits].sort((a, b) => b[1] - a[1]);
  return best && best[1] >= 2 ? best[0] : null;
}

const FAVORITES = "voicemaster_sound_favorites", listeners = new Set<() => void>();
const read = (): ReadonlySet<string> => { try { const v = JSON.parse(localStorage.getItem(FAVORITES) || "[]"); return new Set(Array.isArray(v) ? v.filter((x) => typeof x === "string") : []); } catch { return new Set(); } };
let favorites: ReadonlySet<string> = typeof localStorage === "undefined" ? new Set() : read();
export function toggleFavorite(id: string) {
  const next = new Set(favorites);
  if (!next.delete(id)) next.add(id);
  favorites = next;
  try { localStorage.setItem(FAVORITES, JSON.stringify([...next])); } catch { /* אחסון מלא: המועדפים יישמרו עד לרענון */ }
  listeners.forEach((l) => l());
}
export const useFavorites = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => favorites, () => favorites);
