import type { VercelRequest, VercelResponse } from "@vercel/node";
import { report } from "./_lib/analytics.js";
import { listFeedback, redact } from "./_lib/feedback.js";
import { readDetails } from "./_lib/details.js";
import { listPodcasts } from "./_lib/podcasts.js";
import { accessKey, activeAccess, FEATURES, getJson, putJson, requireAdmin, type Access, type Feature, type Restriction, usersKey, profileKey, effectiveRole, seededAdminUsername, displayUsername, sendFailure } from "./_lib/storage.js";

type UserIndex = Record<string, { userId: string }>;
interface RoleChange { at: string; by: string; user: string; from: string; to: string }
interface ActionEntry { at: string; by: string; user: string; action: "block" | "unblock" | "restrict" | "allow"; feature?: Feature; reason?: string; until?: string }
const auditKey = "_system/audit/roles.json", actionsKey = "_system/audit/actions.json", PODCASTS_SHOWN = 5000;
const send = (res: VercelResponse, status: number, body: unknown) => res.status(status).json(body);

/** חוסם או מגביל משתמש, או מסיר חסימה. הסיבה חובה, מוצגת למשתמש ונשמרת ביומן. */
async function setAccess(res: VercelResponse, admin: any, users: UserIndex, body: any) {
  const userId = String(body.userId || ""), entry = Object.entries(users).find(([, v]) => v.userId === userId), change = body.access ?? {};
  if (!entry) return send(res, 404, { error: "המשתמש לא נמצא" });
  const profile = await getJson<any>(profileKey(userId));
  if (!profile) return send(res, 404, { error: "פרופיל המשתמש לא נמצא" });
  if (userId === admin.userId) return send(res, 400, { error: "אי אפשר להגביל את החשבון הנוכחי" });
  const feature = change.feature === undefined ? undefined : (String(change.feature) as Feature), on = change.on === true;
  if (feature !== undefined && !FEATURES.includes(feature)) return send(res, 400, { error: "הפעולה אינה מוכרת" });
  if (on && (seededAdminUsername(entry[0]) || effectiveRole(profile) === "admin")) return send(res, 400, { error: "אי אפשר להגביל מנהל. יש להסיר קודם את הרשאת הניהול." });
  const reason = redact(String(change.reason || "")).replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 300), until = change.until ? new Date(String(change.until)) : null;
  if (on && reason.length < 2) return send(res, 400, { error: "יש לכתוב סיבה. היא תוצג למשתמש." });
  if (until && (Number.isNaN(until.getTime()) || until.getTime() <= Date.now())) return send(res, 400, { error: "תאריך הסיום חייב להיות בעתיד" });
  const saved = (await getJson<Access>(accessKey(userId))) || {}, limits = { ...saved.features }, at = new Date().toISOString();
  const rule: Restriction = { reason, at, by: displayUsername(admin.username), ...(until ? { until: until.toISOString() } : {}) };
  if (feature) { if (on) limits[feature] = rule; else delete limits[feature]; }
  const { blocked, ...rest } = saved, kept = feature ? blocked : on ? rule : undefined;
  const next: Access = { ...rest, features: limits, ...(kept ? { blocked: kept } : {}) };
  await putJson(accessKey(userId), next);
  const line: ActionEntry = { at, by: rule.by, user: displayUsername(profile.username || entry[0]), action: feature ? (on ? "restrict" : "allow") : on ? "block" : "unblock", ...(feature ? { feature } : {}), ...(on ? { reason, ...(rule.until ? { until: rule.until } : {}) } : {}) };
  await putJson(actionsKey, [line, ...((await getJson<ActionEntry[]>(actionsKey)) || [])].slice(0, 500)).catch((error) => console.warn("[VoiceMaster][admin] audit not kept:", error?.message));
  return send(res, 200, { access: activeAccess(next), entry: line });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    // הבדיקה נעשית לפני כל פעולה, מול הפרופיל השמור ולא מול מה שהדפדפן שולח. שינוי הרשאה חל מיד.
    const admin = await requireAdmin(req);
    if (!admin) return send(res, 403, { error: "אין לך גישה לממשק הניהול" });
    res.setHeader("Cache-Control", "private, no-store");

    if (req.method === "GET" && req.query.view === "usage") return send(res, 200, await report([7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30));
    if (req.method === "GET" && req.query.view === "podcasts") { const all = await listPodcasts(); return send(res, 200, { total: all.length, podcasts: all.slice(0, PODCASTS_SHOWN) }); }
    if (req.method === "GET" && req.query.view === "feedback") return send(res, 200, await listFeedback());

    const users = (await getJson<UserIndex>(usersKey)) || {};
    if (req.method === "GET") {
      const [stats, audit, actions] = await Promise.all([getJson<Record<string, any>>("_system/stats.json"), getJson<RoleChange[]>(auditKey), getJson<ActionEntry[]>(actionsKey)]);
      const list = (await Promise.all(Object.entries(users).map(async ([canonical, account]) => {
        const [profile, access, details] = await Promise.all([getJson<any>(profileKey(account.userId)), getJson<Access>(accessKey(account.userId)), readDetails(account.userId)]);
        return profile ? { userId: account.userId, username: displayUsername(profile.username || canonical), role: effectiveRole(profile), founder: seededAdminUsername(canonical), google: !!profile.googleSub, createdAt: profile.createdAt, access: activeAccess(access), details, avatarUrl: profile.avatarKey ? "/api/auth?action=avatar&userId=" + encodeURIComponent(account.userId) : undefined } : null;
      }))).filter((x): x is NonNullable<typeof x> => !!x);
      list.sort((a, b) => a.username.localeCompare(b.username, "he"));
      return send(res, 200, { stats: stats || {}, users: list, audit: audit || [], actions: actions || [] });
    }
    if (req.method === "PATCH") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      if (body.access) return await setAccess(res, admin, users, body);
      const userId = String(body.userId || ""), role = String(body.role || "");
      if (!userId || !["user", "admin"].includes(role)) return send(res, 400, { error: "נתוני הרשאה לא תקינים" });
      if (userId === admin.userId && role !== "admin") return send(res, 400, { error: "אי אפשר להסיר את הרשאת המנהל מהחשבון הנוכחי" });
      const entry = Object.entries(users).find(([, v]) => v.userId === userId);
      if (!entry) return send(res, 404, { error: "המשתמש לא נמצא" });
      const profile = await getJson<any>(profileKey(userId));
      if (!profile) return send(res, 404, { error: "פרופיל המשתמש לא נמצא" });
      const from = effectiveRole(profile), username = displayUsername(profile.username || entry[0]);
      if (role === "user" && from === "admin" && seededAdminUsername(entry[0])) return send(res, 400, { error: "זהו מנהל ראשי של האתר, וההרשאה שלו קבועה" });
      if (from !== role || profile.role !== role) {
        await putJson(profileKey(userId), { ...profile, role, updatedAt: new Date().toISOString() });
        if (from !== role) await putJson(auditKey, [{ at: new Date().toISOString(), by: displayUsername(admin.username), user: username, from, to: role }, ...((await getJson<RoleChange[]>(auditKey)) || [])].slice(0, 200)).catch((error) => console.warn("[VoiceMaster][admin] audit not kept:", error?.message));
      }
      return send(res, 200, { user: { userId, username, role } });
    }
    return send(res, 405, { error: "Method not allowed" });
  } catch (error: any) { return sendFailure(res, "admin", error); }
}
