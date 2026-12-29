/** התראות דחיפה לדפדפן. המפתחות של האתר נוצרים פעם אחת ונשמרים מוצפנים באחסון, בלי צורך בהגדרה ידנית. */
import { createHash } from "node:crypto";
import webpush from "web-push";
import { getJson, listKeys, putJson, removeObject, seal, unseal } from "./storage.js";

const KEYS = "_system/push/keys.json", CONTACT = "https://voicemaster-studio.vercel.app", FOREVER = 50 * 365 * 86_400;
interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }
let keys: Promise<{ publicKey: string; privateKey: string }> | null = null;
export function pushKeys() {
  return (keys ??= (async () => {
    const saved = await getJson<{ publicKey: string; sealed: string }>(KEYS), opened = saved && unseal<{ privateKey: string }>(saved.sealed);
    if (saved && opened) return { publicKey: saved.publicKey, privateKey: opened.privateKey };
    const made = webpush.generateVAPIDKeys();
    await putJson(KEYS, { publicKey: made.publicKey, sealed: seal({ privateKey: made.privateKey }, FOREVER) });
    return made;
  })().catch((error) => { keys = null; throw error; }));
}
/** השרת פונה לכתובת הזו, ולכן מתקבלים רק שרתי הדחיפה של הדפדפנים. */
const HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com|([\w-]+\.)*push\.apple\.com)$/;
export function readSubscription(input: any): Subscription | null {
  try {
    const url = new URL(input?.endpoint), { p256dh, auth } = input.keys ?? {};
    if (url.protocol !== "https:" || !HOSTS.test(url.hostname) || url.href.length > 1000 || !/^[\w-]{40,200}=*$/.test(p256dh) || !/^[\w-]{10,60}=*$/.test(auth)) return null;
    return { endpoint: url.href, keys: { p256dh, auth } };
  } catch { return null; }
}
const folder = (userId: string) => `_system/push/subs/${userId}/`, fileOf = (userId: string, endpoint: string) => `${folder(userId)}${createHash("sha256").update(endpoint).digest("hex").slice(0, 24)}.json`;
export const subscribe = (userId: string, subscription: Subscription) => putJson(fileOf(userId, subscription.endpoint), subscription);
export const unsubscribe = (userId: string, endpoint: string) => removeObject(fileOf(userId, endpoint)).catch(() => undefined);

export interface PushMessage { title: string; body?: string; href: string; tag: string }
/** שולח למשתמש אחד, או לכולם כשאין userId. לעולם לא מכשיל את הפעולה שגרמה להתראה. */
export async function push(message: PushMessage, userId?: string): Promise<void> {
  try {
    const files = await listKeys(userId ? folder(userId) : "_system/push/subs/", 2000);
    if (!files.length) return;
    const vapidDetails = { subject: CONTACT, ...(await pushKeys()) }, payload = JSON.stringify({ ...message, body: message.body?.slice(0, 200) });
    for (let i = 0; i < files.length; i += 20) await Promise.all(files.slice(i, i + 20).map(async (file) => {
      const subscription = await getJson<Subscription>(file).catch(() => null);
      if (!subscription) return;
      try { await webpush.sendNotification(subscription, payload, { vapidDetails, TTL: 86_400, timeout: 5000 }); }
      catch (error: any) { if ([404, 410].includes(error?.statusCode)) await removeObject(file).catch(() => undefined); else console.warn("[VoiceMaster][push]", error?.statusCode || error?.message); }
    }));
  } catch (error: any) { console.warn("[VoiceMaster][push]", error?.message || error); }
}
