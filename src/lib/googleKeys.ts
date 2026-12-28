import { useSyncExternalStore } from "react";

interface Failure { text: string; link?: { url: string; label: string } }
interface Issue { running: boolean; label: string; error: Failure | null }
let state: Issue = { running: false, label: "", error: null }, controller: AbortController | null = null;
const listeners = new Set<() => void>(), set = (patch: Partial<Issue>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const useKeyIssue = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => state);
export const cancelKey = () => controller?.abort();

const FAILURES: Record<string, Failure> = {
  terms: { text: "לחשבון Google הזה עוד לא אושרו תנאי השימוש של Google Cloud. אשרו אותם פעם אחת ונסו שוב.", link: { url: "https://console.cloud.google.com/", label: "פתיחת Google Cloud" } },
  site_api_disabled: { text: "ההנפקה עוד לא הופעלה עד הסוף אצל מנהל האתר. בינתיים אפשר ליצור מפתח ידנית.", link: { url: "https://aistudio.google.com/apikey", label: "יצירת מפתח" } },
  quota: { text: "חשבון Google הזה הגיע למספר הפרויקטים המרבי. אפשר למחוק פרויקט ישן, או ליצור מפתח בפרויקט קיים.", link: { url: "https://aistudio.google.com/apikey", label: "יצירת מפתח" } },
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

/** מריץ את שלבי ההנפקה בשרת עד לקבלת מפתח, וממתין שיתחיל לפעול. */
export async function issueKey(done: (key: string) => void): Promise<void> {
  if (state.running) return;
  const { signal } = (controller = new AbortController());
  set({ running: true, label: "בודק את חשבון Google", error: null });
  try {
    let step: unknown = {}, key = "", drops = 0;
    while (!key) {
      let response: Response;
      try { response = await fetch("/api/google?action=provision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(step), signal }); }
      catch (error) { if (signal.aborted || ++drops > 3) throw error; await pause(2000, signal); continue; }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { set({ error: FAILURES[data.code] ?? GENERAL }); return; }
      if (data.key) key = data.key;
      else { step = data.state; set({ label: data.label }); if (data.waitMs) await pause(data.waitMs, signal); }
    }
    set({ label: "ממתין שהמפתח יתחיל לפעול" });
    for (let i = 0; i < 18 && !signal.aborted; i++) {
      if ((await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": key }, signal }).catch(() => null))?.ok) break;
      await pause(5000, signal).catch(() => undefined);
    }
    // המפתח כבר קיים בחשבון, ולכן הוא נשמר גם אם ההמתנה בוטלה.
    done(key);
  } catch (error) { if (!signal.aborted) { console.warn("[VoiceMaster][google-keys]", error); set({ error: GENERAL }); } }
  finally { controller = null; set({ running: false, label: "" }); }
}
