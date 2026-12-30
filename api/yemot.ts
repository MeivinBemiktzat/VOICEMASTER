import type { VercelRequest, VercelResponse } from "@vercel/node";
import { Readable } from "node:stream";
import { requireUser, readCookie, seal, sendFailure, unseal } from "./_lib/storage.js";
import { act, download, filePath, publicMfa, publicSession, readUpload, upload, yemot, YemotError } from "./_lib/yemot.js";

export const config = { maxDuration: 60 };
const COOKIE = "vm_yemot", SECONDS = 30 * 60;
interface Session { token: string; userId: string; pending?: boolean }
const cookie = (value: string, seconds: number) => `${COOKIE}=${value}; Path=/api/yemot; HttpOnly; Secure; SameSite=Strict; Max-Age=${seconds}`;
const STATUS: Record<YemotError["code"], number> = { login: 401, expired: 401, mfa: 401, denied: 403, failed: 422, network: 502, input: 400 };

/** תיווך למערכת הטלפונית. הכול ב-POST, כדי שלא יישאר מידע ביומנים ובהיסטוריה. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  const keep = (session: Session) => res.setHeader("Set-Cookie", cookie(seal(session, SECONDS), SECONDS));
  try {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) return res.status(403).json({ error: "הבקשה אינה מורשית" });
    const userId = (await requireUser(req, { feature: "phone" }))?.userId;
    if (!userId) return res.status(401).json({ code: "account", error: "כדי לעבוד עם המערכת הטלפונית יש להתחבר לחשבון במאסטר קול." });
    const action = String(req.query.action || ""), body = Buffer.isBuffer(req.body) ? {} : typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};

    if (action === "login") {
      const username = String(body.number || "").replace(/\D/g, ""), password = String(body.password || "");
      if (!/^\d{6,15}$/.test(username) || !password || password.length > 100) throw new YemotError("input", "הזינו מספר מערכת וסיסמה.");
      const token = String((await yemot("Login", { username, password })).token || "");
      if (!token) throw new YemotError("login", "מספר המערכת או הסיסמה שגויים.");
      try { const session = publicSession(await yemot("GetSession", { token })); keep({ token, userId }); return res.status(200).json({ session }); }
      catch (error) {
        if (!(error instanceof YemotError && error.code === "mfa")) throw error;
        const methods = publicMfa(await yemot("MFASession", { token, action: "getMFAMethods" }));
        keep({ token, userId, pending: true });
        return res.status(200).json({ mfa: methods });
      }
    }
    const saved = unseal<Session>(readCookie(req, COOKIE));
    // האסימון שייך למשתמש שהתחבר. החלפת חשבון באתר מנתקת גם מהמערכת הטלפונית.
    if (!saved || saved.userId !== userId) return res.status(401).json({ code: "expired", error: "אינכם מחוברים למערכת הטלפונית." });
    const session: Session = { token: saved.token, userId, ...(saved.pending ? { pending: true } : {}) };
    if (action === "logout") { res.setHeader("Set-Cookie", cookie("", 0)); await yemot("Logout", { token: session.token }).catch(() => undefined); return res.status(200).json({ ok: true }); }
    if (action === "mfa-send") {
      const type = String(body.type);
      if (!Number.isInteger(body.id) || !["CALL", "SMS", "EMAIL"].includes(type)) throw new YemotError("input", "בחרו לאן לשלוח את הקוד.");
      await yemot("MFASession", { token: session.token, action: "sendMFA", mfaId: body.id, mfaSendType: type, lang: "HE" });
      keep(session); return res.status(200).json({ ok: true });
    }
    if (action === "mfa-check") {
      const code = String(body.code || "").trim();
      if (!/^\d{3,10}$/.test(code)) throw new YemotError("input", "הזינו את הקוד שקיבלתם.");
      const result = await yemot("MFASession", { token: session.token, action: "validMFA", mfaCode: code });
      if (String(result.mfa_valid_status).trim() !== "VALID") throw new YemotError("input", String(result.mfa_valid_status).trim() === "OVERTRY" ? "היו יותר מדי ניסיונות. שלחו קוד חדש." : "הקוד שגוי.");
      const shown = publicSession(await yemot("GetSession", { token: session.token }));
      keep({ token: session.token, userId }); return res.status(200).json({ session: shown });
    }
    if (action === "upload") {
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new YemotError("input", "לא התקבל קובץ.");
      const result = await upload(session.token, readUpload(req.query), req.body);
      keep(session); return res.status(200).json(result);
    }
    if (action === "download") {
      const response = await download(session.token, filePath(body.path));
      keep(session); res.setHeader("Content-Type", response.headers.get("content-type") || "audio/wav");
      return void Readable.fromWeb(response.body as any).on("error", () => res.destroy()).pipe(res);
    }
    const result = await act(session.token, action, body);
    keep(session); return res.status(200).json(result);
  } catch (error) {
    if (!(error instanceof YemotError)) return sendFailure(res, "yemot", error);
    if (error.code === "expired") res.setHeader("Set-Cookie", cookie("", 0));
    return res.status(STATUS[error.code]).json({ code: error.code, error: error.message });
  }
}
