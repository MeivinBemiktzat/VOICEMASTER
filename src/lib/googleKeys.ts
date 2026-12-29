import { useSyncExternalStore } from "react";

interface Failure { text: string; link?: { url: string; label: string } }
export interface ProjectChoice { id: string; name: string; gemini: boolean }
interface Issue { running: boolean; label: string; error: Failure | null; /** אי אפשר ליצור פרויקט, והמשתמש בוחר אחד קיים */ choose: { projects: ProjectChoice[]; reason: string } | null }
let state: Issue = { running: false, label: "", error: null, choose: null }, controller: AbortController | null = null;
const listeners = new Set<() => void>(), set = (patch: Partial<Issue>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const useKeyIssue = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => state);
export const cancelKey = () => controller?.abort();

const AI_STUDIO = "https://aistudio.google.com/apikey";
const FAILURES: Record<string, Failure> = {
  terms: { text: "לחשבון Google הזה עוד לא אושרו תנאי השימוש של Google Cloud. אשרו אותם פעם אחת ונסו שוב.", link: { url: "https://console.cloud.google.com/", label: "פתיחת Google Cloud" } },
  site_api_disabled: { text: "ההנפקה עוד לא הופעלה עד הסוף אצל מנהל האתר. בינתיים אפשר ליצור מפתח ידנית.", link: { url: AI_STUDIO, label: "יצירת מפתח" } },
  user_api_disabled: { text: "Google עוד לא הפעילה שירות שנדרש בפרויקט שלכם. הפעילו אותו בקישור, המתינו כדקה ולחצו שוב על ההנפקה." },
  project_quota: { text: "חשבון Google הזה הגיע למספר הפרויקטים המרבי, ואין בו פרויקט קיים שאפשר להשתמש בו. מחקו פרויקט ישן (המקום מתפנה אחרי כ-30 יום), או צרו מפתח ב-AI Studio.", link: { url: AI_STUDIO, label: "יצירת מפתח" } },
  busy: { text: "Google מגבילה כרגע את קצב הבקשות. המתינו כמה דקות ונסו שוב." },
  policy: { text: "הארגון שמנהל את חשבון Google הזה חוסם יצירת מפתחות. נסו חשבון פרטי." },
  denied: { text: "לחשבון Google הזה אין הרשאה ליצור פרויקטים. נסו חשבון אחר, או צרו מפתח ידנית.", link: { url: "https://aistudio.google.com/apikey", label: "יצירת מפתח" } },
  expired: { text: "ההרשאה של Google פגה. לחצו שוב על ההנפקה." },
  not_configured: { text: "ההנפקה עם Google עדיין לא הוגדרה באתר." },
};
const GENERAL: Failure = { text: "Google לא השלימה את ההנפקה. נסו שוב בעוד דקה: ההנפקה תמשיך מהמקום שבו נעצרה.", link: { url: "https://aistudio.google.com/apikey", label: "או יצירת מפתח ידנית" } };

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(new DOMException("", "AbortError")); }, timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
  signal.addEventListener("abort", stop, { once: true });
});

const failureOf = (data: any): Failure => {
  const known = FAILURES[data?.code] ?? GENERAL, link = typeof data?.link === "string" && data.link.startsWith("https://console.cloud.google.com/") ? data.link : "";
  // הפעלת שירות בפרויקט של האתר אינה בידי המשתמש, ולכן הקישור מוצג רק כשהפרויקט שלו.
  return data?.code === "user_api_disabled" && link ? { text: `${known.text}`, link: { url: link, label: `הפעלת ${data.api}` } } : known;
};
export const dismissChoice = () => set({ choose: null });

/**
 * מריץ את שלבי ההנפקה בשרת עד לקבלת מפתח, ובודק שהוא פועל.
 * works=false: המפתח נוצר ב-Google, אבל עדיין לא התחיל לענות.
 */
export async function issueKey(done: (key: string, works: boolean) => void, project?: string): Promise<void> {
  if (state.running) return;
  const { signal } = (controller = new AbortController());
  set({ running: true, label: "בודק את חשבון Google", error: null, choose: null });
  try {
    let step: unknown = project ? { step: "enable", project } : {}, key = "", drops = 0;
    while (!key) {
      let response: Response;
      try { response = await fetch("/api/google?action=provision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(step), signal }); }
      catch (error) { if (signal.aborted || ++drops > 3) throw error; await pause(2000, signal); continue; }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { set({ error: failureOf(data) }); return; }
      if (data.choose) { set({ choose: { projects: data.choose, reason: data.reason } }); return; }
      if (data.key) key = data.key;
      else { step = data.state; set({ label: data.label }); if (data.waitMs) await pause(data.waitMs, signal); }
    }
    set({ label: "ממתין שהמפתח יתחיל לפעול" });
    let works = false;
    for (let i = 0; i < 18 && !signal.aborted; i++) {
      if ((await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": key }, signal }).catch(() => null))?.ok) { works = true; break; }
      await pause(5000, signal).catch(() => undefined);
    }
    // המפתח כבר קיים בחשבון, ולכן הוא נשמר גם אם ההמתנה בוטלה.
    done(key, works);
  } catch (error) { if (!signal.aborted) { console.warn("[VoiceMaster][google-keys]", error); set({ error: GENERAL }); } }
  finally { controller = null; set({ running: false, label: "" }); }
}
