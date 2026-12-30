import { randomUUID } from "node:crypto";
import { avatarKey, canonicalUsername, displayUsername, effectiveRole, getJson, profileKey, putJson, putObject, removeObject, seededAdminUsername, signAuth, updateStats, usersKey } from "./storage.js";

/** חשבון גוגל נשמר ברשימה בלי salt ו-hash, ולכן אי אפשר להיכנס אליו עם סיסמה. */
export type UserIndex = Record<string, { userId: string; salt?: string; hash?: string }>;
export type Profile = { userId: string; username: string; createdAt: string; updatedAt: string; role?: "user" | "admin"; avatarKey?: string; avatarContentType?: string; avatarSource?: "google" | "upload"; googleSub?: string; googlePicture?: string };
export interface GoogleIdentity { sub: string; name: string; email: string; picture?: string }

export const authCookie = (userId: string, issuedAt?: number) => `vm_auth=${signAuth(userId, issuedAt)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`;
export function publicUser(p: Profile) {
  return { userId: p.userId, username: displayUsername(p.username), role: effectiveRole(p), google: !!p.googleSub, avatarUrl: p.avatarKey ? `/api/auth?action=avatar&v=${encodeURIComponent(`${p.userId.slice(0, 8)}-${Date.parse(p.updatedAt) || 0}`)}` : undefined };
}

const googleKey = (sub: string) => `_system/google/${sub}.json`;

/** מעתיק את תמונת הפרופיל מגוגל לאחסון שלנו. תמונה שהמשתמש העלה בעצמו אינה מוחלפת. */
async function withGooglePicture(profile: Profile, picture?: string): Promise<Profile> {
  if (!picture || (profile.avatarSource === "upload" && profile.googleSub) || (picture === profile.googlePicture && profile.avatarKey)) return profile;
  try {
    const url = new URL(picture);
    if (url.protocol !== "https:" || !/(^|\.)googleusercontent\.com$/.test(url.hostname)) return profile;
    const response = await fetch(url.href.replace(/=s\d+(-c)?$/, "=s256-c"), { signal: AbortSignal.timeout(6000) });
    const type = (response.headers.get("content-type") || "").split(";")[0], extension = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as Record<string, string>)[type];
    if (!response.ok || !extension) return profile;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > 3_000_000) return profile;
    const key = avatarKey(profile.userId, extension);
    await putObject(key, bytes, type);
    if (profile.avatarKey && profile.avatarKey !== key) await removeObject(profile.avatarKey).catch(() => undefined);
    return { ...profile, avatarKey: key, avatarContentType: type, avatarSource: "google", googlePicture: picture };
  } catch (error) { console.warn("[VoiceMaster][google] profile picture skipped:", (error as Error)?.message); return profile; }
}

export function freeUsername(name: string, users: UserIndex): string {
  const base = canonicalUsername(name.replace(/[^\p{L}\p{N}\s_.-]/gu, " ")).replace(/^-+|-+$/g, "").slice(0, 34) || "user";
  const start = base.length < 3 ? `${base}-user` : base;
  // שם ששמור למנהל לא ניתן לפי השם בחשבון גוגל, כי כל אחד יכול לקבוע שם כרצונו.
  for (let i = 1; ; i++) { const name = i === 1 ? start : `${start}-${i}`; if (!Object.hasOwn(users, name) && !seededAdminUsername(name)) return name; }
}

/** מוצא או יוצר את החשבון של משתמש גוגל. currentUserId = חיבור גוגל לחשבון קיים. */
export async function signInWithGoogle(identity: GoogleIdentity, currentUserId: string | null): Promise<Profile | "linked_elsewhere"> {
  const linked = await getJson<{ userId: string }>(googleKey(identity.sub)), existing = linked ? await getJson<Profile>(profileKey(linked.userId)) : null;
  if (existing && currentUserId && existing.userId !== currentUserId) return "linked_elsewhere";
  const now = new Date().toISOString();
  let profile = existing ?? (currentUserId ? await getJson<Profile>(profileKey(currentUserId)) : null), created = false;
  if (!profile) {
    const users = (await getJson<UserIndex>(usersKey)) || {}, username = freeUsername(identity.name || identity.email.split("@")[0], users), userId = randomUUID();
    profile = { userId, username: displayUsername(username), createdAt: now, updatedAt: now, role: "user" };
    users[username] = { userId };
    await putJson(usersKey, users);
    created = true;
  }
  const updated: Profile = { ...(await withGooglePicture(profile, identity.picture)), googleSub: identity.sub };
  if (created || JSON.stringify(updated) !== JSON.stringify(profile)) { updated.updatedAt = now; await putJson(profileKey(updated.userId), updated); }
  if (!existing) await putJson(googleKey(identity.sub), { userId: updated.userId, linkedAt: now });
  if (created) await updateStats({ users: 1 }).catch(() => undefined);
  return updated;
}
