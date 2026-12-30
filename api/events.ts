import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireUser, sendFailure } from "./_lib/storage.js";
import { cleanEvents, storeEvents } from "./_lib/analytics.js";
import { cleanFeedback, removeFeedback, storeFeedback } from "./_lib/feedback.js";
import { pushKeys, readSubscription, subscribe, unsubscribe } from "./_lib/push.js";

/** נתוני שימוש, משוב על תשובות הסוכן והרשמה להתראות. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const action = String(req.query.action || ""), userId: string | undefined = (await requireUser(req))?.userId;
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
    if (action === "feedback") {
      if (body.value === "none") { await removeFeedback(userId, String(body.id || "")); return res.status(200).json({ ok: true }); }
      const item = cleanFeedback(body, userId);
      if (!item) return res.status(400).json({ error: "המשוב אינו תקין" });
      await storeFeedback(item);
      return res.status(200).json({ ok: true });
    }
    const events = cleanEvents(body.events);
    if (events.length) await storeEvents(userId, events);
    return res.status(200).json({ saved: events.length });
  } catch (error) { return sendFailure(res, "events", error); }
}
