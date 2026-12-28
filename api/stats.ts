import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getJson, statsKey, sendFailure } from "./_lib/storage.js";

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  try {
    const stats = await getJson<Record<string, unknown>>(statsKey);
    res.status(200).json(stats || {
      users: 0,
      voiceoversCreated: 0,
      voiceoversToday: 0,
      totalCharacters: 0,
    });
  } catch (error: any) {
    sendFailure(res, "stats", error);
  }
}
