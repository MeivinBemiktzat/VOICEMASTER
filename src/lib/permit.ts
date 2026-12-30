/** בדיקת הרשאה מול השרת לפני הפקה. ההגבלה עצמה נאכפת בשרת בכל שמירה; כאן מונעים הפקה מראש, גם בלשונית שנפתחה לפני ההגבלה. */
import { ApiCallError } from "./geminiClient";

export type Feature = "narration" | "podcast" | "story" | "music" | "studio" | "agent" | "phone" | "community" | "contact";
export const FEATURE_LABELS: Record<Feature, string> = { narration: "קריינות", podcast: "פודקאסטים", story: "סיפורים", music: "מוזיקה", studio: "אולפן", agent: "הסוכן האישי", phone: "מערכת טלפונית", community: "תגובות לעדכונים", contact: "שליחת פניות" };
export interface Limit { reason: string; until?: string }
export type Restrictions = Partial<Record<Feature, Limit>>;
/** העמודים שנסגרים כשהפעולה מוגבלת. */
export const FEATURE_OF: Record<string, Feature> = { "/narration": "narration", "/podcast": "podcast", "/story": "story", "/music": "music", "/editor": "studio", "/agent": "agent", "/phone": "phone" };
export const untilText = (until?: string) => (until ? `עד ${new Date(until).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}` : "ללא מועד סיום");

let account = false, onDenied: () => void = () => undefined;
const allowed = new Map<Feature, number>();
export function setPermitAccount(signedIn: boolean, denied: () => void) { account = signedIn; onDenied = denied; allowed.clear(); }
export async function permit(feature: Feature): Promise<void> {
  if (!account || Date.now() - (allowed.get(feature) ?? 0) < 60_000) return;
  let response: Response;
  // תקלה בשרת החשבונות אינה עוצרת עבודה.
  try { response = await fetch(`/api/auth?action=permit&feature=${feature}`, { credentials: "same-origin", signal: AbortSignal.timeout(6000) }); } catch { return; }
  if (response.ok) { allowed.set(feature, Date.now()); return; }
  if (response.status !== 403) return;
  const data = await response.json().catch(() => ({}));
  if (data.code !== "BLOCKED" && data.code !== "RESTRICTED") return;
  onDenied();
  throw new ApiCallError("Restricted", `הנהלת האתר הגבילה את הפעולה הזו בחשבון שלך. הסיבה: ${data.reason || "לא צוינה"}`);
}
