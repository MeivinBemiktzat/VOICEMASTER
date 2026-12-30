import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireUser, readCookie, seal, sendFailure, StorageError, unseal } from "./_lib/storage.js";
import { authCookie, signInWithGoogle } from "./_lib/accounts.js";
import { authorizeUrl, CLOUD_SCOPE, exchangeCode, googleConfigured, newState, redirectUri, safePath, type OAuthState, type Purpose } from "./_lib/googleOAuth.js";
import { advance, ProvisionError, readState } from "./_lib/googleKeys.js";

const STATE_COOKIE = "vm_google_state", TOKEN_COOKIE = "vm_google_token", TOKEN_SECONDS = 15 * 60;
const cookie = (name: string, value: string, seconds: number) => `${name}=${value}; Path=/api/google; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
/** מחזיר את המשתמש לעמוד שממנו יצא, עם תוצאה קצרה שהאתר מציג. */
const back = (res: VercelResponse, path: string, result: string) => res.redirect(302, `${path}?google=${result}`);

async function callback(req: VercelRequest, res: VercelResponse) {
  const saved = unseal<OAuthState>(readCookie(req, STATE_COOKIE)), page = saved ? (saved.purpose === "login" ? "/login" : saved.purpose === "keys" ? "/settings/keys" : "/settings/account") : "/login";
  const clear = cookie(STATE_COOKIE, "", 0);
  res.setHeader("Set-Cookie", clear);
  if (!saved || typeof req.query.state !== "string" || req.query.state !== saved.state) return back(res, page, "expired");
  if (typeof req.query.code !== "string") return back(res, page, req.query.error === "access_denied" ? "cancelled" : "failed");
  try {
    const { accessToken, scope, identity } = await exchangeCode(req.query.code, saved.verifier, redirectUri(req));
    if (saved.purpose === "keys") {
      if (!scope.split(" ").includes(CLOUD_SCOPE)) return back(res, page, "scope");
      res.setHeader("Set-Cookie", [clear, cookie(TOKEN_COOKIE, seal({ token: accessToken }, TOKEN_SECONDS), TOKEN_SECONDS)]);
      return back(res, page, "keys");
    }
    const current = saved.purpose === "link" ? await requireUser(req).catch((error) => { if (error instanceof StorageError) throw error; return null; }) : null;
    if (saved.purpose === "link" && !current) return back(res, "/login", "expired");
    const profile = await signInWithGoogle(identity, current?.userId ?? null);
    if (profile === "linked_elsewhere") return back(res, page, "linked_elsewhere");
    res.setHeader("Set-Cookie", [clear, authCookie(profile.userId)]);
    return back(res, saved.purpose === "link" ? page : saved.from, saved.purpose === "link" ? "linked" : "ok");
  } catch (error: any) {
    if (error instanceof StorageError) { console.error(`[VoiceMaster][google][STORAGE] ${error.code}: ${error.message}`); return back(res, page, "storage"); }
    console.error("[VoiceMaster][google]", error?.message || error);
    return back(res, page, "failed");
  }
}

async function provision(req: VercelRequest, res: VercelResponse) {
  const saved = unseal<{ token: string }>(readCookie(req, TOKEN_COOKIE));
  if (!saved) return res.status(401).json({ code: "expired" });
  try {
    const result = await advance(saved.token, readState(req.body));
    if ("key" in result) {
      // ההרשאה ל-Google Cloud חזקה ונדרשה רק להנפקה, ולכן מבטלים אותה מיד.
      await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: saved.token }), signal: AbortSignal.timeout(5000) }).catch(() => undefined);
      res.setHeader("Set-Cookie", cookie(TOKEN_COOKIE, "", 0));
    }
    return res.status(200).json(result);
  } catch (error: any) {
    if (!(error instanceof ProvisionError)) throw error;
    console.error(`[VoiceMaster][google-keys] ${error.code}: ${error.message}`);
    return res.status(error.code === "expired" ? 401 : 422).json({ code: error.code, api: error.api, link: error.link });
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const action = String(req.query.action || "");
    if (req.method === "GET" && action === "config") return res.status(200).json({ enabled: googleConfigured() });
    if (!googleConfigured()) return action === "start" ? back(res, "/login", "not_configured") : res.status(503).json({ code: "not_configured" });
    if (req.method === "GET" && action === "start") {
      const purpose: Purpose = req.query.purpose === "keys" || req.query.purpose === "link" ? req.query.purpose : "login";
      if (purpose === "link" && !await requireUser(req).catch(() => null)) return back(res, "/login", "expired");
      const state = newState(purpose, safePath(req.query.from), req);
      res.setHeader("Set-Cookie", cookie(STATE_COOKIE, seal(state, 600), 600));
      return res.redirect(302, authorizeUrl(state, redirectUri(req)));
    }
    if (req.method === "GET" && action === "callback") return await callback(req, res);
    if (req.method === "POST" && action === "provision") return await provision(req, res);
    return res.status(405).json({ code: "method" });
  } catch (error) { return sendFailure(res, "google", error); }
}
