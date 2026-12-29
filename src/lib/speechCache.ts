/**
 * קטעי דיבור שכבר הופקו, שמורים בדפדפן. כשמפיקים שוב אותו משפט באותו קול, סגנון ומודל,
 * או כשמתקנים מילה אחת בטקסט ארוך, רק מה שהשתנה נשלח לספק.
 */
import { decodeWav, encodeWav, type PcmAudio } from "./audio/wav";

const DB = "voicemaster_speech", STORE = "pieces", MAX_BYTES = 120 * 1024 * 1024, REUSE = "voicemaster_reuse_speech";
interface Entry { key: string; blob: Blob; size: number; usedAt: number }

export const reusesSpeech = () => { if (typeof indexedDB === "undefined" || !globalThis.crypto?.subtle) return false; try { return localStorage.getItem(REUSE) !== "false"; } catch { return true; } };
export const setReusesSpeech = (value: boolean) => { try { localStorage.setItem(REUSE, String(value)); } catch { /* אחסון חסום */ } };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: "key" }).createIndex("usedAt", "usedAt"); };
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
}
async function withStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode), request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request ? request.result : undefined); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export async function speechKey(parts: unknown): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(parts)));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** תקלה במטמון לעולם אינה מפריעה להפקה: פשוט מפיקים מחדש. */
export async function readSpeech(key: string): Promise<PcmAudio | null> {
  try {
    const entry = await withStore<Entry>("readonly", (s) => s.get(key));
    if (!entry?.blob) return null;
    void withStore("readwrite", (s) => { s.put({ ...entry, usedAt: Date.now() }); }).catch(() => undefined);
    return decodeWav(new Uint8Array(await entry.blob.arrayBuffer()));
  } catch { return null; }
}
export async function writeSpeech(key: string, audio: PcmAudio): Promise<void> {
  try {
    const blob = encodeWav(audio);
    await withStore("readwrite", (s) => { s.put({ key, blob, size: blob.size, usedAt: Date.now() }); });
    await prune();
  } catch { /* אין מקום או שהאחסון חסום */ }
}
async function prune() {
  const db = await open();
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite"), list: Array<{ key: string; size: number }> = [];
      tx.objectStore(STORE).index("usedAt").openCursor(null, "prev").onsuccess = (e) => {
        const cursor = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
        if (cursor) { list.push({ key: cursor.value.key, size: cursor.value.size }); cursor.continue(); return; }
        let total = 0;
        for (const item of list) { total += item.size; if (total > MAX_BYTES) tx.objectStore(STORE).delete(item.key); }
      };
      tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); tx.onabort = () => resolve();
    });
  } finally { db.close(); }
}
export async function speechCacheSize(): Promise<{ count: number; bytes: number }> {
  try { const all = (await withStore<Entry[]>("readonly", (s) => s.getAll())) ?? []; return { count: all.length, bytes: all.reduce((n, e) => n + e.size, 0) }; } catch { return { count: 0, bytes: 0 }; }
}
export const clearSpeechCache = () => withStore("readwrite", (s) => { s.clear(); }).then(() => undefined);
