/** הגדרות נגישות. כל אפשרות מוחלת מיד על כל האתר ונשמרת בדפדפן. */
import { useSyncExternalStore } from "react";

export interface A11y {
  contrast: "normal" | "high";
  colors: "normal" | "soft" | "gray";
  font: "site" | "readable";
  lineHeight: 0 | 1 | 2;
  letterSpacing: 0 | 1 | 2;
  links: boolean; headings: boolean; focus: boolean; targets: boolean; cursor: boolean; ruler: boolean;
  /** system: לפי הגדרת מערכת ההפעלה */
  motion: "system" | "reduce";
  mascot: boolean;
  /** full: גם הפתעות אקראיות. calm: רק תגובות לאירועים. still: בלי תנועה */
  mascotMotion: "full" | "calm" | "still";
}
export const A11Y_DEFAULTS: A11y = { contrast: "normal", colors: "normal", font: "site", lineHeight: 0, letterSpacing: 0, links: false, headings: false, focus: false, targets: false, cursor: false, ruler: false, motion: "system", mascot: true, mascotMotion: "full" };
const KEY = "voicemaster_a11y", listeners = new Set<() => void>();
function read(): A11y {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    // מקבלים רק ערכים מהסוג הצפוי, כדי שנתון פגום לא ישבור את התצוגה.
    return Object.fromEntries(Object.entries(A11Y_DEFAULTS).map(([k, v]) => [k, typeof saved?.[k] === typeof v ? saved[k] : v])) as unknown as A11y;
  } catch { return A11Y_DEFAULTS; }
}
let state = read();
function apply() {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(state)) root.dataset[`a11y${key[0].toUpperCase()}${key.slice(1)}`] = String(value);
}
export const getA11y = () => state;
export function setA11y(patch: Partial<A11y>) {
  state = { ...state, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* אחסון חסום */ }
  apply(); listeners.forEach((l) => l());
}
export const resetA11y = () => setA11y(A11Y_DEFAULTS);
export const useA11y = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, getA11y);
export const lessMotion = () => state.motion === "reduce" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (typeof document !== "undefined") apply();
