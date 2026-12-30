/** כותרות, תיאורים וכתובות של כל עמודי האתר. מכאן נבנים גם העמודים הסטטיים, מפת האתר והנתונים המובנים. */
export const SITE = "https://voicemaster-studio.vercel.app", BRAND = "מאסטר קול", BRAND_EN = "VoiceMaster";
export const HOME_TITLE = "מאסטר קול - אתר קריינות מתקדם מבית אריה AI";

export interface PageMeta { title: string; description: string; /** שם קצר לניווט ולפירורי הלחם */ name: string; /** עמוד ציבורי: מתי התוכן עודכן */ updated?: string; parent?: string }
/** העמודים שמיועדים למנועי חיפוש. כל עמוד כאן נבנה כקובץ HTML מלא ונכנס למפת האתר. */
export const PUBLIC: Record<string, PageMeta> = {
  "/": { name: "דף הבית", title: HOME_TITLE, description: "מאסטר קול (VoiceMaster) הוא אתר קריינות בעברית: הופכים טקסט לדיבור בקולות AI, יוצרים פודקאסט, מתמללים אודיו ועורכים באולפן מלא, ישירות בדפדפן.", updated: "2026-12-29" },
  "/services": { name: "השירותים", title: "השירותים שלנו: קריינות, פודקאסט, תמלול ואולפן אודיו | מאסטר קול", description: "כל מה שאפשר לעשות במאסטר קול: קריינות בעברית, הפיכת טקסט לדיבור, פודקאסט AI, תמלול אודיו, עריכה באולפן רב-ערוצי ומוזיקת רקע.", updated: "2026-12-29" },
  "/services/hebrew-narration": { name: "קריינות בעברית", parent: "/services", title: "קריינות בעברית: יצירת קריינות AI אונליין | מאסטר קול", description: "מחולל קריינות בעברית עם עשרות קולות, 21 סגנונות הגשה והנחיות בימוי בתוך הטקסט. למוקדים, לסרטוני הדרכה, לפרסומות ולספרי שמע.", updated: "2026-12-29" },
  "/services/text-to-speech": { name: "טקסט לדיבור", parent: "/services", title: "הפיכת טקסט לדיבור בעברית: איך להגיע להגייה נכונה | מאסטר קול", description: "מדריך מעשי להפיכת טקסט לדיבור בעברית: ניקוד במקומות הנכונים, מספרים וראשי תיבות, הפסקות, טקסטים ארוכים ותיקון משפט בלי להפיק הכול מחדש.", updated: "2026-12-29" },
  "/services/ai-podcast": { name: "פודקאסט AI", parent: "/services", title: "יצירת פודקאסט AI בעברית עם שני דוברים | מאסטר קול", description: "יוצרים פודקאסט בעברית מנושא או מתסריט: שני דוברים עם קול ושם לכל אחד, אורך לבחירה עד 20 דקות, מוזיקת פתיחה ועריכה באותו מקום.", updated: "2026-12-29" },
  "/services/transcription": { name: "תמלול אודיו", parent: "/services", title: "תמלול אודיו ווידאו בעברית, כולל כתוביות SRT | מאסטר קול", description: "תמלול הקלטות בעברית, ביידיש ובשפות נוספות. אפשר לתמלל במכשיר עצמו בלי לשלוח את ההקלטה, לערוך את הטקסט ולהוריד קובץ טקסט או כתוביות.", updated: "2026-12-29" },
  "/services/audio-studio": { name: "אולפן אודיו", parent: "/services", title: "אולפן אודיו אונליין: עריכה, מיקס וייצוא בדפדפן | מאסטר קול", description: "אולפן עריכת אודיו רב-ערוצי בעברית בלי התקנה: חיתוך, הקלטה, 81 אפקטים, מיקסר, הנמכת מוזיקה בזמן דיבור וייצוא ל-MP3, ל-WAV ולטלפוניה.", updated: "2026-12-29" },
  "/services/background-music": { name: "מוזיקת רקע", parent: "/services", title: "מוזיקת רקע ואפקטים לקריינות ולפודקאסט | מאסטר קול", description: "יצירת מוזיקת רקע לפי מצב רוח ובאורך מדויק, אפקטים קוליים מובנים, וטיפים לשילוב מוזיקה בלי להסתיר את הדיבור.", updated: "2026-12-29" },
  "/guide/keys": { name: "מדריך מפתחות", title: "איך יוצרים מפתח API ל-Gemini, ל-ElevenLabs ול-Groq | מאסטר קול", description: "מדריך בעברית, שלב אחר שלב, ליצירת מפתח API אישי ולהוספתו לאתר. מפתח אחד של Gemini מספיק כדי להתחיל להפיק קריינות.", updated: "2026-12-29" },
  "/about": { name: "אודות", title: "אודות מאסטר קול: מי אנחנו ומה נשמר אצלנו", description: "מאסטר קול (VoiceMaster) הוא אולפן קריינות בעברית שנבנה על ידי אריה AI ומייבין במקצת. כאן כתוב מה האתר עושה, איפה נשמרות ההקלטות ומה נשמר בשרת.", updated: "2026-12-29" },
};
/** עמודי העבודה והחשבון. הם פתוחים לשימוש, אבל אין בהם תוכן לתוצאות החיפוש. */
export const APP: Record<string, string> = {
  "/agent": "הסוכן האישי", "/narration": "הפקת קריינות", "/podcast": "הפקת פודקאסט", "/story": "סיפורים", "/voices": "עיצוב קולות", "/mix": "קריינות על מוזיקה", "/cover": "MP3 עם עטיפה", "/music": "מוזיקה", "/editor": "האולפן", "/history": "הספרייה", "/settings": "הגדרות", "/tools": "תמלול וכלי שמע",
  "/phone": "מערכת טלפונית", "/login": "התחברות", "/register": "יצירת חשבון", "/admin": "ממשק ניהול", "/updates": "עדכונים", "/contact": "יצירת קשר",
};

export interface Meta { title: string; description: string; canonical?: string; index: boolean }
export function metaOf(pathname: string): Meta {
  const path = pathname.replace(/\/+$/, "") || "/", page = Object.hasOwn(PUBLIC, path) ? PUBLIC[path] : undefined;
  if (page) return { title: page.title, description: page.description, canonical: SITE + path, index: true };
  const base = `/${path.split("/")[1]}`, name = Object.hasOwn(APP, base) && (base === path || base === "/settings") ? APP[base] : undefined;
  if (path === "/app") return { title: BRAND, description: PUBLIC["/"].description, index: false };
  return { title: name ? `${name} | ${BRAND}` : `העמוד לא נמצא | ${BRAND}`, description: PUBLIC["/"].description, index: false };
}
/** מעדכן את הכותרת ואת תגי העמוד במעבר בין עמודים בלי טעינה מחדש. */
export function applyMeta(pathname: string) {
  const meta = metaOf(pathname);
  document.title = meta.title;
  const set = (selector: string, make: () => HTMLElement, attribute: string, value?: string) => {
    let el = document.head.querySelector<HTMLElement>(selector);
    if (value === undefined) return el?.remove();
    if (!el) document.head.append((el = make()));
    el.setAttribute(attribute, value);
  };
  const tag = (name: string, attrs: Record<string, string>) => () => Object.assign(document.createElement(name), attrs);
  set('meta[name="description"]', tag("meta", { name: "description" }), "content", meta.description);
  set('meta[name="robots"]', tag("meta", { name: "robots" }), "content", meta.index ? "index, follow, max-image-preview:large" : "noindex, follow");
  set('link[rel="canonical"]', tag("link", { rel: "canonical" }), "href", meta.canonical);
}
