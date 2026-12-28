import { useCallback, useSyncExternalStore } from "react";
import { STORAGE_KEYS } from "../lib/storage";

/** מצב התצוגה משותף לכל האתר, כדי שכל הכפתורים יציגו תמיד את אותו מצב. */
const listeners = new Set<() => void>();
let dark = (() => { try { return localStorage.getItem(STORAGE_KEYS.darkMode) !== "false"; } catch { return true; } })();

export const isDarkMode = () => dark;
export function setDark(value: boolean) {
  dark = value;
  document.documentElement.classList.toggle("dark", value);
  try { localStorage.setItem(STORAGE_KEYS.darkMode, String(value)); } catch { /* אחסון חסום */ }
  listeners.forEach((listener) => listener());
}

export function useDarkMode() {
  const isDark = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => dark);
  return { isDark, toggle: useCallback(() => setDark(!dark), []) };
}
