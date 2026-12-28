import { createHash, randomBytes } from "node:crypto";
import type { GoogleIdentity } from "./accounts.js";

const env = (name: string) => String(process.env[name] || "").trim().replace(/^["']|["']$/g, "").trim();
export const CLOUD_SCOPE = "https://www.googleapis.com/auth/cloud-platform";
export type Purpose = "login" | "link" | "keys";
export interface OAuthState { state: string; verifier: string; purpose: Purpose; from: string }

export const googleConfigured = () => !!env("GOOGLE_CLIENT_ID") && !!env("GOOGLE_CLIENT_SECRET");
/** כתובת שרשומה ב-Google ומעבירה הלאה לאתר הזה. משמשת כשאי אפשר לרשום את הדומיין של האתר עצמו. */
const relay = () => { const url = env("GOOGLE_RELAY_URL"); return url && !/^https?:/i.test(url) ? `https://${url}` : url; };
const siteUrl = (req: any) => {
  const fixed = env("VOICEMASTER_PUBLIC_URL").replace(/\/+$/, "");
  return fixed ? (/^https?:/i.test(fixed) ? fixed : `https://${fixed}`) : `https://${String(req.headers?.["x-forwarded-host"] || req.headers?.host || "").split(",")[0].trim()}`;
};
export const redirectUri = (req: any) => relay() || `${siteUrl(req)}/api/google/callback`;
/** רק נתיב פנימי באתר, כדי שאי אפשר יהיה להשתמש בהתחברות להפניה לאתר זר. */
export const safePath = (value: unknown) => (typeof value === "string" && /^\/(?:[a-z0-9-]+)?$/i.test(value) ? value : "/");

export function newState(purpose: Purpose, from: string, req?: any): OAuthState {
  // ההעברה צריכה לדעת לאיזה אתר לחזור. היא מקבלת רק אתרים שמוגדרים אצלה.
  const site = relay() && req ? `.${Buffer.from(new URL(siteUrl(req)).host).toString("base64url")}` : "";
  return { state: randomBytes(24).toString("base64url") + site, verifier: randomBytes(32).toString("base64url"), purpose, from };
}
export function authorizeUrl(state: OAuthState, redirect: string): string {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: env("GOOGLE_CLIENT_ID"), redirect_uri: redirect, response_type: "code", access_type: "online", state: state.state,
    prompt: state.purpose === "keys" ? "select_account consent" : "select_account",
    scope: state.purpose === "keys" ? `openid email ${CLOUD_SCOPE}` : "openid email profile",
    code_challenge: createHash("sha256").update(state.verifier).digest("base64url"), code_challenge_method: "S256",
  })}`;
}

export async function exchangeCode(code: string, verifier: string, redirect: string): Promise<{ accessToken: string; scope: string; identity: GoogleIdentity }> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({ code, code_verifier: verifier, client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token || !data.id_token) throw new Error(`Google token exchange failed: ${data.error || response.status} ${data.error_description || ""}`.trim());
  return { accessToken: data.access_token, scope: String(data.scope || ""), identity: readIdentity(data.id_token) };
}
/** האסימון מגיע ישירות מ-Google ב-TLS, ולכן די בבדיקת הנמען, המנפיק והתוקף. */
export function readIdentity(idToken: string): GoogleIdentity {
  const claims = JSON.parse(Buffer.from(idToken.split(".")[1] || "", "base64url").toString("utf8"));
  if (claims.aud !== env("GOOGLE_CLIENT_ID") || !["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) || !(claims.exp * 1000 > Date.now()) || !/^\d{5,40}$/.test(String(claims.sub))) throw new Error("Google identity token is not valid for this site");
  return { sub: String(claims.sub), name: String(claims.name || ""), email: String(claims.email || ""), picture: claims.picture ? String(claims.picture) : undefined };
}
