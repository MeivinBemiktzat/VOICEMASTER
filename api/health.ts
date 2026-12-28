import type { VercelRequest, VercelResponse } from "@vercel/node";
import { credentialHint, getJson, statsKey, StorageError } from "./_lib/storage.js";

/** בדיקת מצב האחסון. פותחים את /api/health אחרי עדכון מפתחות כדי לוודא שהחיבור תקין. */
export default async function handler(_req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    await getJson(statsKey);
    return res.status(200).json({ ok: true, storage: "OK" });
  } catch (error) {
    return res.status(503).json({ ok: false, storage: error instanceof StorageError ? error.code : "UNKNOWN", ...(error instanceof StorageError && error.code === "STORAGE_CREDENTIALS" ? { hint: credentialHint() } : {}) });
  }
}
