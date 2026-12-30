/**
 * קולות שהמשתמש עיצב ב-Gemini לפי תיאור (Voice design).
 * הקול נשמר אצל Google בפרויקט של המפתח שיצר אותו, ולכן שומרים כאן גם טביעה קצרה של המפתח, ולא את המפתח עצמו.
 */
import { useSyncExternalStore } from "react";
import { ApiCallError, availableKeys, geminiRequest, type RequestOptions } from "./geminiClient";
import { readStoredArray, writeStored } from "./storage";
import type { ApiCallOptions, VoiceOption } from "./types";

export interface DesignedVoice { id: string; name: string; prompt: string; gender: "male" | "female" | "neutral"; model: string; key: string; createdAt: number }
export const DESIGN_MODELS = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"];
const KEY = "voicemaster_designed_voices", listeners = new Set<() => void>();
let list: DesignedVoice[] = typeof localStorage === "undefined" ? [] : readStoredArray<DesignedVoice>(KEY).filter((v) => v && typeof v.id === "string" && typeof v.name === "string" && typeof v.key === "string");
const commit = (next: DesignedVoice[]) => { list = next; writeStored(KEY, list); listeners.forEach((l) => l()); };
export const designedVoices = () => list;
export const useDesignedVoices = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, designedVoices, designedVoices);
export const isDesigned = (id: string) => list.some((v) => v.id === id) || /^voice_/.test(id);
export const designedName = (id: string) => list.find((v) => v.id === id)?.name;

/** טביעה חד-כיוונית קצרה, שאי אפשר לשחזר ממנה את המפתח. */
export function keyMark(key: string): string { let h = 0xcbf29ce4n; for (const c of key) h = ((h ^ BigInt(c.charCodeAt(0))) * 0x100000001b3n) & 0xffffffffffffn; return h.toString(36).slice(0, 8); }
export const usableVoices = (opts: ApiCallOptions) => { const marks = new Set([opts.currentApiKey, ...opts.savedApiKeys].filter(Boolean).map(keyMark)); return list.filter((v) => marks.has(v.key)); };
export const designedOptions = (opts: ApiCallOptions): VoiceOption[] => usableVoices(opts).map((v) => ({ id: v.id, name: v.name, gender: v.gender, description: "קול בעיצוב אישי" }));
/** קול מעוצב זמין רק עם המפתח שיצר אותו. */
export function pinKey<T extends ApiCallOptions>(voice: string, opts: T): T {
  const saved = list.find((v) => v.id === voice);
  if (!saved) return opts;
  const key = [opts.currentApiKey, ...opts.savedApiKeys].find((k) => k && keyMark(k) === saved.key);
  if (!key) throw new ApiCallError("Designed voice key missing", `הקול "${saved.name}" נוצר עם מפתח Gemini שאינו שמור כאן. הוסיפו את המפתח או בחרו קול אחר.`, undefined, "request");
  return { ...opts, currentApiKey: key, savedApiKeys: [] };
}

export interface VoiceDraft { id: string; sample: Blob; key: string; model: string }
/** יוצר קול לפי תיאור ומחזיר דוגמה. הקול נוסף לרשימה רק אחרי שמירה. */
export async function designVoice(input: { name: string; prompt: string; gender: DesignedVoice["gender"]; model: string }, opts: RequestOptions): Promise<VoiceDraft> {
  const key = availableKeys(opts)[0], prompt = input.prompt.trim();
  if (prompt.length < 10) throw new ApiCallError("Prompt too short", "תארו את הקול במשפט אחד לפחות.");
  const data = await geminiRequest("voices", { scope: "voice-design", timeoutMs: 120_000, body: { store: true, voice: { model: input.model, type: "prompted", display_name: input.name.trim().slice(0, 60) || "קול אישי", language_code: "he-IL", ...(input.gender === "neutral" ? {} : { gender: input.gender }), prompted: { input: prompt } } } }, { ...opts, currentApiKey: key, savedApiKeys: [] });
  const id = String(data?.id || data?.name || "").split("/").pop(), sample = data?.sample_audio ?? data?.sampleAudio;
  if (!id) throw new ApiCallError("No voice returned", "Google לא החזירה קול. נסו לשנות את התיאור.", undefined, "output");
  const bytes = Uint8Array.from(atob(String(sample?.data ?? "").replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  return { id, key: keyMark(key), model: input.model, sample: new Blob([bytes], { type: sample?.mime_type || sample?.mimeType || "audio/wav" }) };
}
export function keepVoice(draft: VoiceDraft, info: { name: string; prompt: string; gender: DesignedVoice["gender"] }): DesignedVoice {
  const voice = { id: draft.id, key: draft.key, model: draft.model, name: info.name.trim().slice(0, 60) || "קול אישי", prompt: info.prompt.trim(), gender: info.gender, createdAt: Date.now() };
  commit([voice, ...list.filter((v) => v.id !== voice.id)]);
  return voice;
}
export const renameVoice = (id: string, name: string) => { if (name.trim()) commit(list.map((v) => (v.id === id ? { ...v, name: name.trim().slice(0, 60) } : v))); };
/** מוחק גם אצל Google, כשהמפתח המתאים קיים. קול שכבר נמחק שם יורד מהרשימה. */
export async function deleteVoice(ref: { id: string; key: string }, opts: RequestOptions): Promise<void> {
  const key = [opts.currentApiKey, ...opts.savedApiKeys].find((k) => k && keyMark(k) === ref.key);
  if (key) try { await geminiRequest(`voices/${encodeURIComponent(ref.id)}`, { method: "DELETE", scope: "voice-design" }, { ...opts, currentApiKey: key, savedApiKeys: [], once: true }); } catch (error) { if (!(error instanceof ApiCallError) || error.status !== 404) throw error; }
  commit(list.filter((v) => v.id !== ref.id));
}
