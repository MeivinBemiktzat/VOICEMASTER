/** משוב על תשובות הסוכן. הבחירה נשמרת בדפדפן, ולמשתמש מחובר נשלחת גם להנהלת האתר. */
export const FEEDBACK_REASONS = ["לא מדויק", "לא הבין אותי", "פעל לא נכון", "ארוך מדי", "קצר מדי", "ניסוח לא מתאים"];
export type FeedbackValue = "up" | "down";
export interface FeedbackInput { id: string; value: FeedbackValue | "none"; reasons?: string[]; note?: string; question?: string; answer?: string; tools?: string[]; model?: string }
const STORE = "voicemaster_feedback";
type Kept = Record<string, { value: FeedbackValue; reasons?: string[]; note?: string }>;
const read = (): Kept => { try { return JSON.parse(localStorage.getItem(STORE) || "{}") ?? {}; } catch { return {}; } };
export const savedFeedback = (id: string): Kept[string] | undefined => read()[id];
export async function sendFeedback(input: FeedbackInput): Promise<void> {
  const response = await fetch("/api/events?action=feedback", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, question: input.question?.slice(0, 1200), answer: input.answer?.slice(0, 3000) }) }).catch(() => null);
  if (!response?.ok) throw new Error(response?.status === 401 ? "כדי לשלוח משוב יש להתחבר לחשבון." : "המשוב לא נשלח. נסו שוב.");
  const all = read();
  delete all[input.id];
  if (input.value !== "none") all[input.id] = { value: input.value, reasons: input.reasons, note: input.note };
  try { localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-400)))); } catch { /* הסימון יישאר עד לרענון */ }
}
