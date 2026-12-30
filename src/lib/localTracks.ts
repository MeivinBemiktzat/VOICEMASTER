import type { TrackKind } from "./types";

const DB_NAME = "voicemaster_local";
const STORE = "tracks";
/** בעלים זמני להקלטות שנוצרו בלי חשבון. עוברות לחשבון בהתחברות הבאה. */
export const LOCAL_OWNER = "local";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export interface LocalTrack {
  ownerId: string; id: string; title: string; voice: string; style: string; createdAt: number;
  kind: TrackKind; duration?: number; sourceText?: string; timing?: number[]; model?: string; blob: Blob;
}

export function storageMessage(error: unknown): string {
  return (error as DOMException)?.name === "QuotaExceededError"
    ? "אין מספיק מקום פנוי בדפדפן. מחקו הקלטות ישנות מהספרייה ונסו שוב."
    : "לא ניתן לשמור בדפדפן. ייתכן שהאחסון חסום או שהחלון במצב פרטי.";
}

async function write(action: (store: IDBObjectStore, all: LocalTrack[]) => void): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite"), store = tx.objectStore(STORE), request = store.getAll();
      request.onsuccess = () => action(store, (request.result || []) as LocalTrack[]);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Storage transaction aborted"));
    });
  } finally { db.close(); }
}

export async function saveTrack(track: LocalTrack): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(track);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Storage transaction aborted"));
    });
  } finally { db.close(); }
}

export async function getTracks(ownerId: string): Promise<LocalTrack[]> {
  const db = await openDb();
  try {
    const all = await new Promise<LocalTrack[]>((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
    return all.filter((t) => t && typeof t === "object" && t.ownerId === ownerId && typeof t.id === "string" && t.blob instanceof Blob)
      .sort((a, b) => b.createdAt - a.createdAt);
  } finally { db.close(); }
}

export const deleteTrack = (ownerId: string, id: string) =>
  write((store, all) => all.forEach((t) => { if (t?.id === id && t.ownerId === ownerId) store.delete(t.id); }));

export const renameTrack = (ownerId: string, id: string, title: string) =>
  write((store, all) => all.forEach((t) => { if (t?.id === id && t.ownerId === ownerId) store.put({ ...t, title }); }));

export const clearTracks = (ownerId: string) =>
  write((store, all) => all.forEach((t) => { if (t?.ownerId === ownerId && typeof t.id === "string") store.delete(t.id); }));

export const adoptLocalTracks = (ownerId: string) =>
  write((store, all) => all.forEach((t) => { if (t?.ownerId === LOCAL_OWNER) store.put({ ...t, ownerId }); }));
