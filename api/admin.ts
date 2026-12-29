import type { VercelRequest, VercelResponse } from "@vercel/node";
import { report } from "./_lib/analytics.js";
import { listPodcasts } from "./_lib/podcasts.js";
import { getJson, putJson, requireAdmin, usersKey, profileKey, effectiveRole, seededAdminUsername, displayUsername, sendFailure } from "./_lib/storage.js";

type UserIndex = Record<string, { userId: string }>;
interface RoleChange { at: string; by: string; user: string; from: string; to: string }
const auditKey = "_system/audit/roles.json", PODCASTS_SHOWN = 5000;
const send = (res: VercelResponse, status: number, body: unknown) => res.status(status).json(body);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    // הבדיקה נעשית לפני כל פעולה, מול הפרופיל השמור ולא מול מה שהדפדפן שולח. שינוי הרשאה חל מיד.
    const admin = await requireAdmin(req);
    if (!admin) return send(res, 403, { error: "אין לך גישה לממשק הניהול" });
    res.setHeader("Cache-Control", "private, no-store");

    if (req.method === "GET" && req.query.view === "usage") return send(res, 200, await report([7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30));
    if (req.method === "GET" && req.query.view === "podcasts") { const all = await listPodcasts(); return send(res, 200, { total: all.length, podcasts: all.slice(0, PODCASTS_SHOWN) }); }

    const users = (await getJson<UserIndex>(usersKey)) || {};
    if (req.method === "GET") {
      const [stats, audit] = await Promise.all([getJson<Record<string, any>>("_system/stats.json"), getJson<RoleChange[]>(auditKey)]);
      const list = (await Promise.all(Object.entries(users).map(async ([canonical, account]) => {
        const profile = await getJson<any>(profileKey(account.userId));
        return profile ? { userId: account.userId, username: displayUsername(profile.username || canonical), role: effectiveRole(profile), founder: seededAdminUsername(canonical), google: !!profile.googleSub, createdAt: profile.createdAt, avatarUrl: profile.avatarKey ? "/api/auth?action=avatar&userId=" + encodeURIComponent(account.userId) : undefined } : null;
      }))).filter((x): x is NonNullable<typeof x> => !!x);
      list.sort((a, b) => a.username.localeCompare(b.username, "he"));
      return send(res, 200, { stats: stats || {}, users: list, audit: audit || [] });
    }
    if (req.method === "PATCH") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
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
