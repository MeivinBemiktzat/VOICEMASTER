import type { VercelRequest, VercelResponse } from "@vercel/node";
import { checkStorage, credentialHint, StorageError } from "./_lib/storage.js";
import { googleConfigured, redirectUri } from "./_lib/googleOAuth.js";

const HINTS: Partial<Record<string, () => string>> = {
  STORAGE_CREDENTIALS: credentialHint,
  STORAGE_BUCKET: () => "the key works, but the bucket named in HF_STORAGE_NAMESPACE / HF_STORAGE_BUCKET does not exist or the token cannot access it",
};
/** בדיקת מצב החיבורים. פותחים את /api/health אחרי עדכון משתנים כדי לוודא שהכול תקין. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  const google = { google: googleConfigured() ? "OK" : "NOT_CONFIGURED", googleRedirectUri: redirectUri(req) };
  try {
    await checkStorage();
    return res.status(200).json({ ok: true, storage: "OK", ...google });
  } catch (error) {
    const code = error instanceof StorageError ? error.code : "UNKNOWN", hint = HINTS[code]?.();
    console.error("[VoiceMaster][health]", error instanceof StorageError ? `${code}: ${error.message}` : error);
    return res.status(503).json({ ok: false, storage: code, ...(hint ? { hint } : {}), ...google });
  }
}
