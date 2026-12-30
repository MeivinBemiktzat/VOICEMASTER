import { cleanPodcasts, storePodcasts } from "./_lib/podcasts.js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { randomUUID } from "node:crypto";
import { accessKey, assertAllowed, getJson, putJson, requireUser, type Access, updateStats, sendFailure, voicesKey } from "./_lib/storage.js";

function sendError(res: VercelResponse, status: number, message: string) {
  res.status(status).json({ error: message });
}

type Voices = Partial<Record<"gemini" | "elevenlabs", { id: string; at: number }>>;
/** שומר את הקול שהפיק עכשיו, בלי לגעת בקול של הספק השני. */
async function keepVoice(userId: string, value: unknown) {
  if (typeof value !== "string" || !/^[\w:./-]{1,120}$/.test(value)) return;
  const voices = (await getJson<Voices>(voicesKey(userId))) || {};
  voices[value.startsWith("el:") ? "elevenlabs" : "gemini"] = { id: value, at: Date.now() };
  await putJson(voicesKey(userId), voices);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const requestId = randomUUID();
  const startedAt = Date.now();
  const log = (message: string, data: Record<string, unknown> = {}) =>
    console.log("[VoiceMaster][voiceovers]", JSON.stringify({
      requestId, method: req.method, message, ...data, elapsedMs: Date.now() - startedAt
    }));
  log("request_start", { url: req.url });

  try {
    const user = await requireUser(req);
    if (!user) return sendError(res, 401, "יש להתחבר כדי ליצור קריינות");

    if (req.method === "GET") {
      res.setHeader("Cache-Control", "private, no-store");
      return res.status(200).json({ voices: (await getJson<Voices>(voicesKey(user.userId))) || {} });
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      // רישום פודקאסטים שהופקו לפני שהרישום נוסף, או שהדיווח עליהם נכשל. אינו נספר שוב בסטטיסטיקה.
      if (body.kind === "podcasts") return res.status(200).json({ ok: true, added: await storePodcasts(user.userId, cleanPodcasts(body.podcasts)) });
      const feature = body.kind === "podcast" || body.kind === "story" ? body.kind : "narration";
      assertAllowed(await getJson<Access>(accessKey(user.userId)), feature);
      const sourceText = typeof body.sourceText === "string" ? body.sourceText : "";
      // הטקסט עצמו אינו נשלח עוד. לשוניות ישנות שעדיין שולחות אותו נספרות באותה דרך.
      const chars = Math.min(1_000_000, Math.max(0, Math.floor(Number(body.characters ?? sourceText.length)) || 0));
      log("voiceover_authorized", { userId: user.userId, username: user.username, characters: chars });
      await updateStats({ voiceoversCreated: 1, totalCharacters: chars });
      if (body.kind === "narration") await keepVoice(user.userId, body.voice).catch((error) => console.warn("[VoiceMaster][voiceovers] voice not kept:", error?.message));
      let recorded = false;
      if (body.kind === "podcast" && body.podcast) { try { const records = cleanPodcasts([body.podcast]); await storePodcasts(user.userId, records); recorded = records.length > 0; } catch (error: any) { console.warn("[VoiceMaster][voiceovers] podcast not recorded:", error?.message); } }
      return res.status(200).json({ ok: true, recorded, user: { userId: user.userId, username: user.username } });
    }

    return sendError(res, 405, "Method not allowed");
  } catch (error: any) {
    return sendFailure(res, "voiceovers", error);
  }
}
