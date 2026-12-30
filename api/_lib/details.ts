/** פרטים אישיים שהמשתמש ממלא מרצונו. שם המשתמש אינו כאן, כי הוא קבוע. */
import { getJson, key, putJson } from "./storage.js";

export interface Details { fullName?: string; email?: string; phone?: string; organization?: string }
export const detailsKey = (userId: string) => key(userId, "details.json");
const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
/** מחזיר את הפרטים הנקיים, או הודעה על שדה שאינו תקין. */
export function cleanDetails(input: any): Details | string {
  const fullName = text(input?.fullName, 60), email = text(input?.email, 120), phone = text(input?.phone, 24), organization = text(input?.organization, 80);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return "כתובת הדואר אינה תקינה";
  if (phone && (!/^[+\d][\d\s()-]{5,}$/.test(phone) || phone.replace(/\D/g, "").length < 7)) return "מספר הטלפון אינו תקין";
  return Object.fromEntries(Object.entries({ fullName, email, phone, organization }).filter(([, v]) => v));
}
export const readDetails = (userId: string) => getJson<Details>(detailsKey(userId)).then((d) => d ?? {});
export const saveDetails = (userId: string, details: Details) => putJson(detailsKey(userId), details);
