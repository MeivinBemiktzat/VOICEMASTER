/** הקול האחרון שהפיק קריינות בהצלחה, בנפרד לכל ספק ולכל חשבון. */
import type { VoiceOption } from "./types";
import { STORAGE_KEYS, readText, writeStored } from "./storage";
import { LOCAL_OWNER } from "./localTracks";
import { providerOf, type SpeechProvider } from "./speech";

export type VoiceMemory = Partial<Record<SpeechProvider, { id: string; at: number }>>;
/** ברירת המחדל לכל ספק היא קול גברי. */
export const DEFAULT_VOICE: Record<SpeechProvider, string> = { gemini: "Charon", elevenlabs: "el:JBFqnCBsd6RMkjVDRZzb" };
const PREFERRED = [DEFAULT_VOICE.gemini, "Achird", DEFAULT_VOICE.elevenlabs];
const PROVIDERS: SpeechProvider[] = ["gemini", "elevenlabs"], keyOf = (owner: string) => `voicemaster_used_voices_${owner}`;

/** רק ערכים תקינים, ורק קול ששייך לספק שהוא רשום בו. */
export function cleanVoices(value: unknown): VoiceMemory {
  const memory: VoiceMemory = {};
  for (const p of PROVIDERS) {
    const v = (value as VoiceMemory | null)?.[p];
    if (v && typeof v.id === "string" && v.id && v.id.length <= 120 && providerOf(v.id) === p && Number.isFinite(v.at)) memory[p] = { id: v.id, at: v.at };
  }
  return memory;
}
/** לכל ספק נשאר הקול שהופק אחרון. */
export function mergeVoices(a: VoiceMemory, b: VoiceMemory): VoiceMemory {
  const merged: VoiceMemory = {};
  for (const p of PROVIDERS) { const best = [a[p], b[p]].filter((v) => !!v).sort((x, y) => y.at - x.at)[0]; if (best) merged[p] = best; }
  return merged;
}
/** הקול שנבחר מראש: של הספק המבוקש, או של הספק שהיה בשימוש אחרון. */
export function startingVoice(memory: VoiceMemory, provider?: SpeechProvider): string {
  if (provider) return memory[provider]?.id ?? DEFAULT_VOICE[provider];
  return Object.values(memory).sort((x, y) => y.at - x.at)[0]?.id ?? DEFAULT_VOICE.gemini;
}
/** קול גברי מהרשימה. except: קול שכבר תפוס, למשל של הדובר השני. */
export function maleVoice(voices: VoiceOption[], except?: string): VoiceOption | undefined {
  const free = voices.filter((v) => v.id !== except), men = free.filter((v) => v.gender === "male");
  return men.find((v) => PREFERRED.includes(v.id)) ?? men[0] ?? free.find((v) => v.gender !== "female") ?? free[0];
}

/** בחירות מהגרסה הקודמת, שנשמרו בלי תאריך. */
function legacyVoices(): VoiceMemory {
  const memory: VoiceMemory = {}, current = readText(STORAGE_KEYS.voice);
  for (const p of PROVIDERS) { const id = readText(`${STORAGE_KEYS.voice}_${p}`); if (id) memory[p] = { id, at: 1 }; }
  if (current) memory[providerOf(current)] = { id: current, at: 2 };
  return cleanVoices(memory);
}
export function readVoices(owner: string): VoiceMemory {
  let saved: VoiceMemory = {};
  try { saved = cleanVoices(JSON.parse(readText(keyOf(owner), "{}"))); } catch { /* נתון פגום */ }
  return owner === LOCAL_OWNER ? mergeVoices(saved, legacyVoices()) : saved;
}
export const writeVoices = (owner: string, memory: VoiceMemory) => { writeStored(keyOf(owner), memory); };
export function rememberVoice(owner: string, id: string, at = Date.now()): void {
  writeVoices(owner, mergeVoices(readVoices(owner), cleanVoices({ [providerOf(id)]: { id, at } })));
}
/** מה שהופק בדפדפן לפני ההתחברות עובר לחשבון, כמו ההקלטות עצמן, ולא נשאר למשתמש הבא. */
export function adoptLocalVoices(owner: string): VoiceMemory {
  const merged = mergeVoices(readVoices(owner), readVoices(LOCAL_OWNER));
  writeVoices(owner, merged);
  try { for (const key of [keyOf(LOCAL_OWNER), STORAGE_KEYS.voice, ...PROVIDERS.map((p) => `${STORAGE_KEYS.voice}_${p}`)]) localStorage.removeItem(key); } catch { /* אחסון חסום */ }
  return merged;
}
