/** חיבור למערכת הטלפונית של ימות המשיח, דרך השרת של האתר. האסימון נשמר בעוגייה מוצפנת שהדפדפן אינו קורא. */
import { useSyncExternalStore } from "react";
import { encodeWav } from "./audio/wav";
import { toSpeechPcm } from "./transcribe";
import { measured } from "./usage";

export interface PhoneSession { number: string; name: string; units: number; unitsExpire: string }
export interface MfaMethod { id: number; label: string; note: string; types: Array<"CALL" | "SMS" | "EMAIL"> }
export interface PhoneFile { name: string; size: number; duration: string; date: string; title: string }
export interface PhoneFolder { path: string; title: string; type: string; folders: Array<{ name: string; type: string; title: string }>; files: PhoneFile[]; configs: Array<{ name: string; size: number; date: string }>; messages: Array<{ name: string; label: string }> }
export interface PhoneCalls { count: number; calls: Array<{ from: string; duration: number; path: string }> }
export class PhoneError extends Error { constructor(readonly code: string, message: string) { super(message); } }
export const EXTENSION_TYPES = [{ value: "playfile", label: "השמעת קבצים" }, { value: "menu", label: "תפריט" }, { value: "record", label: "הקלטה" }, { value: "voice_mail", label: "תא קולי" }];

interface State { session: PhoneSession | null; checked: boolean }
let state: State = { session: null, checked: false };
const listeners = new Set<() => void>(), set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const usePhone = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => state);
export const getPhone = () => state;

async function send(action: string, init: { body?: BodyInit; type?: string; query?: Record<string, string>; signal?: AbortSignal }): Promise<Response> {
  let response: Response;
  try { response = await fetch(`/api/yemot?${new URLSearchParams({ action, ...init.query })}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": init.type ?? "application/json" }, body: init.body ?? "{}", signal: init.signal }); }
  catch (error) { if (init.signal?.aborted) throw error; throw new PhoneError("network", "לא ניתן להתחבר לשרת. בדקו את החיבור לאינטרנט."); }
  if (response.ok) return response;
  const data = await response.json().catch(() => ({}));
  if (["expired", "account"].includes(data.code)) set({ session: null, checked: true });
  throw new PhoneError(String(data.code || response.status), String(data.error || "המערכת הטלפונית אינה זמינה כרגע."));
}
export const phone = async <T = { ok: true }>(action: string, body: Record<string, unknown> = {}): Promise<T> => (await send(action, { body: JSON.stringify(body) })).json();

export async function checkPhone(): Promise<PhoneSession | null> {
  try { const session = await phone<PhoneSession>("status"); set({ session, checked: true }); return session; }
  catch (error) { set({ session: null, checked: true }); if (error instanceof PhoneError && ["expired", "account", "mfa"].includes(error.code)) return null; throw error; }
}
/** מחזיר את שיטות האימות כשנדרש אימות דו-שלבי, או null כשההתחברות הושלמה. */
export async function loginPhone(number: string, password: string): Promise<MfaMethod[] | null> {
  const result = await phone<{ session?: PhoneSession; mfa?: MfaMethod[] }>("login", { number, password });
  if (result.session) set({ session: result.session, checked: true });
  return result.mfa ?? null;
}
export const sendCode = (id: number, type: string) => phone("mfa-send", { id, type });
export async function checkCode(code: string) { const { session } = await phone<{ session: PhoneSession }>("mfa-check", { code }); set({ session, checked: true }); }
export async function logoutPhone() { await phone("logout").catch(() => undefined); set({ session: null, checked: true }); }

export const join = (path: string, name: string) => (path === "/" || !path ? name : `${path.replace(/^\/+|\/+$/g, "")}/${name}`);
const CHUNK = 3_500_000;
export interface UploadTarget { /** תיקייה, או נתיב מלא לקובץ */ path: string; numbered: boolean; replace?: boolean }
/** ממיר ל-WAV חד-ערוצי, כמקובל בטלפוניה, ומעלה בחלקים. */
export function uploadToPhone(audio: Blob, target: UploadTarget, opts: { onProgress?: (fraction: number, message: string) => void; signal?: AbortSignal } = {}): Promise<string> {
  return measured({ kind: "phone", provider: "device", model: "upload" }, async () => {
    opts.onProgress?.(0, "מכין את הקובץ לטלפון");
    const wav = encodeWav({ samples: await toSpeechPcm(audio), sampleRate: 16000 }), id = crypto.randomUUID(), total = Math.ceil(wav.size / CHUNK);
    let path = "";
    for (let index = 0; index < total; index++) {
      opts.onProgress?.(index / total, "מעלה למערכת הטלפונית");
      const offset = index * CHUNK, response = await send("upload", { type: "application/octet-stream", body: wav.slice(offset, offset + CHUNK), signal: opts.signal, query: { id, index: String(index), offset: String(offset), total: String(total), size: String(wav.size), name: "audio.wav", path: target.path, numbered: target.numbered ? "1" : "0", replace: target.replace ? "1" : "0" } });
      path = (await response.json()).path || path;
    }
    return path || target.path;
  });
}
export const downloadFromPhone = async (path: string): Promise<Blob> => (await send("download", { body: JSON.stringify({ path }) })).blob();
