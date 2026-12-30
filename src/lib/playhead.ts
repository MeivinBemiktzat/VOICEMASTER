/** מה מתנגן עכשיו בנגני האתר, כדי שכתוביות יוכלו להתקדם יחד עם ההשמעה. */
import { useSyncExternalStore } from "react";

export interface Playhead { id: string; time: number; playing: boolean }
let head: Playhead | null = null;
const listeners = new Set<() => void>(), seekers = new Map<string, (time: number) => void>();
export const setPlayhead = (next: Playhead | null) => { head = next; listeners.forEach((l) => l()); };
export const getPlayhead = () => head;
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
/** ערך שמחושב מהנגינה. הרכיב מתעדכן רק כשהערך משתנה, ולא בכל מסגרת. */
export const usePlayhead = <T extends string | number | boolean | null>(pick: (head: Playhead | null) => T): T => useSyncExternalStore(subscribe, () => pick(head));
export const onSeek = (id: string, seek: (time: number) => void) => { seekers.set(id, seek); return () => { if (seekers.get(id) === seek) seekers.delete(id); }; };
export const seekPlayer = (id: string, time: number) => seekers.get(id)?.(time);

/** השמעה אוטומטית: הבקשה ממתינה עד שהנגן של ההקלטה מופיע על המסך. */
let wanted: { id: string; until: number } | null = null; const waiting = new Set<() => void>();
export const requestAutoplay = (id: string) => { wanted = { id, until: Date.now() + 8000 }; waiting.forEach((l) => l()); };
export const takeAutoplay = (id: string) => { if (wanted?.id !== id || Date.now() > wanted.until) return false; wanted = null; return true; };
export const onAutoplay = (cb: () => void) => { waiting.add(cb); return () => { waiting.delete(cb); }; };
