/** ההנחיות הקוליות שהמשתמש יצר. נשמרות בדפדפן ומוכרות בכל מקום שבו יש הנחיות. */
import { useSyncExternalStore } from "react";
import { byBuiltIn, setPersonal, type Personal } from "./audio/directions";
import { readStoredArray, writeStored } from "./storage";

const KEY = "voicemaster_directions", listeners = new Set<() => void>(), MAX = 60;
const clean = (value: any): Personal[] => (value && typeof value.name === "string" && typeof value.style === "string" && value.name.trim() && value.style.trim() ? [{ id: String(value.id || crypto.randomUUID()), name: value.name.trim().slice(0, 40), style: value.style.trim().slice(0, 400) }] : []);
let list: Personal[] = typeof localStorage === "undefined" ? [] : readStoredArray<unknown>(KEY).flatMap(clean).slice(0, MAX);
setPersonal(list);
const commit = (next: Personal[]) => { list = next; setPersonal(list); writeStored(KEY, list); listeners.forEach((l) => l()); };
export const myDirections = () => list;
export const useMyDirections = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, myDirections, myDirections);
export function saveDirection(input: { id?: string; name: string; style: string }): Personal {
  const name = input.name.replace(/[[\]\n]/g, " ").replace(/\s+/g, " ").trim(), style = input.style.trim();
  if (!name || !/\p{L}/u.test(name)) throw new Error("תנו שם להנחיה."); if (name.length > 40) throw new Error("השם ארוך מדי. עד 40 תווים.");
  if (!style) throw new Error("כתבו איך הקול צריך להישמע."); if (style.length > 400) throw new Error("התיאור ארוך מדי. עד 400 תווים.");
  if (byBuiltIn(name)) throw new Error(`"${name}" היא הנחיה מובנית. בחרו שם אחר.`);
  if (list.some((d) => d.id !== input.id && d.name === name)) throw new Error(`כבר יש הנחיה בשם "${name}".`);
  if (!input.id && list.length >= MAX) throw new Error(`אפשר לשמור עד ${MAX} הנחיות.`);
  const item = { id: input.id ?? crypto.randomUUID(), name, style };
  commit(list.some((d) => d.id === item.id) ? list.map((d) => (d.id === item.id ? item : d)) : [...list, item]);
  return item;
}
export const deleteDirection = (id: string) => commit(list.filter((d) => d.id !== id));
