/** העדפות עבודה שנשמרות בדפדפן: השמעה אוטומטית, כתוביות וסרגל צד מקופל. */
import { useSyncExternalStore } from "react";

export interface Prefs { /** להשמיע תוצר מיד כשהוא מוכן */ autoplay: boolean; /** סימון המילים בזמן ההשמעה */ captions: boolean; /** סרגל הצד מציג סמלים בלבד */ sideCollapsed: boolean }
const DEFAULTS: Prefs = { autoplay: true, captions: true, sideCollapsed: false }, KEY = "voicemaster_prefs", listeners = new Set<() => void>();
function read(): Prefs {
  try { const saved = JSON.parse(localStorage.getItem(KEY) || "{}"); return Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, typeof saved?.[k] === "boolean" ? saved[k] : v])) as unknown as Prefs; } catch { return DEFAULTS; }
}
let state = typeof localStorage === "undefined" ? DEFAULTS : read();
export const getPrefs = () => state;
export function setWorkPrefs(patch: Partial<Prefs>) {
  state = { ...state, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* אחסון חסום */ }
  listeners.forEach((l) => l());
}
export const usePrefs = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, getPrefs, () => DEFAULTS);
