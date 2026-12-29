import type { VercelRequest, VercelResponse } from "@vercel/node";
import { authenticatedUserId, sendFailure } from "./_lib/storage.js";
import { cleanEvents, storeEvents } from "./_lib/analytics.js";
import { pushKeys, readSubscription, subscribe, unsubscribe } from "./_lib/push.js";

/** נתוני שימוש והרשמה להתראות. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const action = String(req.query.action || ""), userId = authenticatedUserId(req);
    if (!userId) return res.status(401).json({ error: "יש להתחבר" });
    if (req.method === "GET" && action === "push-key") return res.status(200).json({ publicKey: (await pushKeys()).publicKey });
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    if (action === "push-subscribe") {
      const subscription = readSubscription(body.subscription);
      if (!subscription) return res.status(400).json({ error: "הדפדפן שלח רישום שאינו נתמך" });
      await subscribe(userId, subscription);
      return res.status(200).json({ ok: true });
    }
    if (action === "push-unsubscribe") { await unsubscribe(userId, String(body.endpoint || "")); return res.status(200).json({ ok: true }); }
    const events = cleanEvents(body.events);
    if (events.length) await storeEvents(userId, events);
    return res.status(200).json({ saved: events.length });
  } catch (error) { return sendFailure(res, "events", error); }
}
