import { LOCAL_OWNER } from "../localTracks";
import type { AgentMessage, Content } from "./agent";

export interface Chat { id: string; ownerId: string; title: string; named?: boolean; pinned?: boolean; createdAt: number; updatedAt: number; messages: AgentMessage[]; contents: Content[]; temporary?: boolean }
export interface MemoryItem { id: string; text: string; createdAt: number; by: "agent" | "user" }
export interface Memory { ownerId: string; enabled: boolean; items: MemoryItem[]; instructions: string }
export const emptyMemory = (ownerId: string): Memory => ({ ownerId, enabled: true, items: [], instructions: "" });
export const MAX_MEMORIES = 80, MAX_MEMORY_TEXT = 300;

const DB = "voicemaster_agent", LEGACY = "voicemaster_agent_chat";
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore("chats", { keyPath: "id" }); request.result.createObjectStore("memory", { keyPath: "ownerId" }); };
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
}
async function run<T>(store: "chats" | "memory", mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode), request = action(tx.objectStore(store));
      tx.oncomplete = () => resolve(request ? request.result : undefined); tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export const saveChat = (chat: Chat) => run("chats", "readwrite", (s) => void s.put(chat));
export const deleteChats = (ids: string[]) => run("chats", "readwrite", (s) => ids.forEach((id) => s.delete(id)));
export const saveMemory = (memory: Memory) => run("memory", "readwrite", (s) => void s.put(memory));

export const titleFrom = (text: string) => { const line = text.replace(/\s+/g, " ").trim().replace(/^(?:(?:שלום|היי|הי|בבקשה|אנא|אפשר|תוכל(?:י|ו)?|אני (?:רוצה|צריך|צריכה|מבקש|מבקשת))(?=[\s,.!]|$)[,.!\s]*)+/u, "").trim() || text.trim(); return line.length > 48 ? `${line.slice(0, 47).replace(/\s+\S*$/, "")}…` : line || "שיחה חדשה"; };

/** טוען את השיחות והזיכרון. מה שנוצר לפני ההתחברות עובר לחשבון, כמו ההקלטות. */
export async function loadAgentData(ownerId: string): Promise<{ chats: Chat[]; memory: Memory }> {
  let chats = ((await run<Chat[]>("chats", "readonly", (s) => s.getAll())) ?? []);
  const memories = (await run<Memory[]>("memory", "readonly", (s) => s.getAll())) ?? [];
  // השיחה היחידה שנשמרה לפני שנוסף דף הסוכן.
  try {
    const old = JSON.parse(localStorage.getItem(LEGACY) || "null");
    if (Array.isArray(old?.messages) && old.messages.length && Array.isArray(old.contents)) {
      const now = Date.now(), chat: Chat = { id: crypto.randomUUID(), ownerId, title: titleFrom(old.messages.find((m: any) => m.role === "user")?.text ?? ""), createdAt: now, updatedAt: now, messages: old.messages, contents: old.contents };
      await saveChat(chat); chats = [...chats, chat];
    }
    localStorage.removeItem(LEGACY);
  } catch { /* שיחה ישנה פגומה אינה חוסמת את הטעינה */ }
  let memory = memories.find((m) => m.ownerId === ownerId) ?? emptyMemory(ownerId);
  if (ownerId !== LOCAL_OWNER) {
    const mine = chats.filter((c) => c.ownerId === LOCAL_OWNER), guest = memories.find((m) => m.ownerId === LOCAL_OWNER);
    for (const chat of mine) { chat.ownerId = ownerId; await saveChat(chat); }
    if (guest) {
      memory = { ...memory, enabled: memory.enabled && guest.enabled, instructions: memory.instructions || guest.instructions, items: [...memory.items, ...guest.items.filter((g) => !memory.items.some((m) => m.text === g.text))].slice(-MAX_MEMORIES) };
      await saveMemory(memory); await run("memory", "readwrite", (s) => void s.delete(LOCAL_OWNER));
    }
  }
  return { chats: chats.filter((c) => c.ownerId === ownerId).sort((a, b) => b.updatedAt - a.updatedAt), memory };
}
