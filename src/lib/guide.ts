import { useSyncExternalStore } from "react";

/** מקומות שאפשר להצביע עליהם. המזהה תואם ל-data-guide שבממשק. */
export const GUIDE_TARGETS: Array<{ id: string; page: string; label: string; needs?: "dock:mixer" | "dock:rack" | "dock:piano" | "dock:sound" | "browser" | "inspector" }> = [
  { id: "agent.chats", page: "/agent", label: "רשימת השיחות עם הסוכן" }, { id: "agent.memory", page: "/agent", label: "הזיכרון של הסוכן" }, { id: "settings.google", page: "/settings/keys", label: "הנפקת מפתח Gemini עם חשבון Google" },
  { id: "nav.narration", page: "*", label: "קישור לעמוד הקריינות" }, { id: "nav.podcast", page: "*", label: "קישור לפודקאסט" }, { id: "nav.music", page: "*", label: "קישור למוזיקה" }, { id: "nav.editor", page: "*", label: "קישור לאולפן" }, { id: "nav.history", page: "*", label: "קישור לספרייה" }, { id: "nav.account", page: "*", label: "תפריט החשבון: הגדרות, מצב בהיר או כהה, התחברות" }, { id: "nav.agent", page: "*", label: "פתיחת הסוכן" },
  { id: "narration.text", page: "/narration", label: "תיבת הטקסט לקריינות" }, { id: "narration.voice", page: "/narration", label: "בחירת קול" }, { id: "narration.style", page: "/narration", label: "בחירת סגנון" }, { id: "narration.create", page: "/narration", label: "כפתור הפקת הקריינות" },
  { id: "nav.collapse", page: "*", label: "קיפול והרחבה של הסרגל הצדדי" }, { id: "settings.playback", page: "/settings/playback", label: "השמעה אוטומטית וכתוביות" },
  { id: "story.idea", page: "/story", label: "רעיון וכתיבת סיפור בעזרת AI" }, { id: "story.characters", page: "/story", label: "הדמויות והקולות שלהן" }, { id: "story.lines", page: "/story", label: "שורות הסיפור" }, { id: "story.create", page: "/story", label: "מוזיקה והפקת הסיפור" },
  { id: "voices.design", page: "/voices", label: "עיצוב קול לפי תיאור" }, { id: "mix.settings", page: "/mix", label: "כיוון ההנמכה האוטומטית" }, { id: "cover.create", page: "/cover", label: "יצירת MP3 עם עטיפה" },
  { id: "podcast.script", page: "/podcast", label: "התסריט" }, { id: "podcast.create", page: "/podcast", label: "כפתור הפקת הפודקאסט" },
  { id: "music.maker", page: "/music", label: "יצירת מוזיקה" }, { id: "library.list", page: "/history", label: "רשימת ההקלטות" },
  { id: "settings.mascot", page: "/settings/appearance", label: "הצגת דמות המיקרופון ורמת התנועה שלה" }, { id: "settings.keys", page: "/settings/keys", label: "מפתחות Gemini, ElevenLabs ו-Groq" }, { id: "settings.models", page: "/settings/models", label: "בחירת מודלים לקריינות ולשפה" }, { id: "settings.eleven", page: "/settings/models", label: "מודל וכוונון ElevenLabs" }, { id: "settings.transcribe", page: "/settings/models", label: "מנוע התמלול לקבצים ולדיבור" }, { id: "settings.look", page: "/settings/appearance", label: "מראה: צבע, רקע, גודל טקסט" }, { id: "settings.a11y", page: "/settings/accessibility", label: "נגישות" }, { id: "settings.notify", page: "/settings/notifications", label: "התראות וצלילים" }, { id: "settings.usage", page: "/settings/usage", label: "שימוש, מכסות וחיסכון" }, { id: "settings.account", page: "/settings/account", label: "חשבון" },
  { id: "guide.keys", page: "/guide/keys", label: "מדריך ליצירת מפתחות" }, { id: "tools.transcribe", page: "/tools", label: "תמלול קובץ" }, { id: "tools.voice", page: "/tools", label: "ניקוי רעש והחלפת קול" }, { id: "tools.sound", page: "/tools", label: "אפקט קולי לפי תיאור" }, { id: "phone.login", page: "/phone", label: "התחברות למערכת הטלפונית" }, { id: "phone.upload", page: "/phone", label: "העלאה למערכת הטלפונית" }, { id: "nav.tools", page: "*", label: "קישור לתמלול וכלי שמע" }, { id: "nav.phone", page: "*", label: "קישור למערכת הטלפונית" }, { id: "nav.notices", page: "*", label: "ההתראות" }, { id: "narration.provider", page: "/narration", label: "בחירת ספק הקריינות" }, { id: "narration.directions", page: "/narration", label: "הוספת הנחיות קוליות" }, { id: "podcast.minutes", page: "/podcast", label: "אורך הפודקאסט בדקות" },
  { id: "studio.menus", page: "/editor", label: "שורת התפריטים" }, { id: "studio.menu.file", page: "/editor", label: "תפריט קובץ: פרויקט חדש, גיבוי, פתיחה" }, { id: "studio.menu.help", page: "/editor", label: "תפריט עזרה" },
  { id: "studio.transport", page: "/editor", label: "שורת הנגינה" }, { id: "studio.play", page: "/editor", label: "נגינה" }, { id: "studio.record", page: "/editor", label: "הקלטה מהמיקרופון" }, { id: "studio.loop", page: "/editor", label: "לולאה" }, { id: "studio.tempo", page: "/editor", label: "קצב ומשקל" }, { id: "studio.metronome", page: "/editor", label: "מטרונום" }, { id: "studio.tools", page: "/editor", label: "כלי העריכה: בחירה, חיתוך, ציור, מחק" }, { id: "studio.split", page: "/editor", label: "פיצול בסמן" }, { id: "studio.export", page: "/editor", label: "ייצוא" },
  { id: "studio.timeline", page: "/editor", label: "ציר הזמן והערוצים" }, { id: "studio.browser", page: "/editor", label: "דפדפן הצלילים", needs: "browser" }, { id: "studio.upload", page: "/editor", label: "העלאת קובץ שמע", needs: "browser" }, { id: "studio.browser.library", page: "/editor", label: "ההקלטות שלי בדפדפן", needs: "browser" }, { id: "studio.browser.beats", page: "/editor", label: "מקצבים מוכנים", needs: "browser" }, { id: "studio.browser.music", page: "/editor", label: "מוזיקת רקע בדפדפן", needs: "browser" }, { id: "studio.browser.sfx", page: "/editor", label: "אפקטים קוליים", needs: "browser" },
  { id: "studio.inspector", page: "/editor", label: "פאנל עריכת קליפ או ערוץ", needs: "inspector" }, { id: "studio.docks", page: "/editor", label: "לשוניות החלון התחתון" }, { id: "studio.dock.mixer", page: "/editor", label: "לשונית המיקסר" }, { id: "studio.dock.rack", page: "/editor", label: "לשונית המקצבים" }, { id: "studio.dock.piano", page: "/editor", label: "לשונית התווים" }, { id: "studio.dock.sound", page: "/editor", label: "לשונית עיצוב הצליל" }, { id: "studio.automation", page: "/editor", label: "אוטומציית עוצמה" },
  { id: "studio.mixer", page: "/editor", label: "המיקסר", needs: "dock:mixer" }, { id: "studio.rack", page: "/editor", label: "רשת הצעדים", needs: "dock:rack" }, { id: "studio.pattern-place", page: "/editor", label: "הוספת התבנית לציר", needs: "dock:rack" }, { id: "studio.piano", page: "/editor", label: "עורך התווים", needs: "dock:piano" }, { id: "studio.sound", page: "/editor", label: "עיצוב הצליל", needs: "dock:sound" },
];

export interface GuideStep { target: string; text: string }
let steps: GuideStep[] = [], index = 0, snapshot: { steps: GuideStep[]; index: number } | null = null;
const listeners = new Set<() => void>(), publish = () => { snapshot = steps.length ? { steps, index } : null; listeners.forEach((l) => l()); };
export const useGuide = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => snapshot);
export function startGuide(next: GuideStep[]) { steps = next; index = 0; publish(); }
export function goGuide(to: number) { if (to >= steps.length) return endGuide(); index = Math.max(0, to); publish(); }
export function endGuide() { steps = []; publish(); }

export const targetInfo = (id: string) => GUIDE_TARGETS.find((t) => t.id === id);
/** מוצא את הרכיב הגלוי. אותו מזהה קיים לפעמים גם בתפריט הרחב וגם בתפריט הנייד. */
export function guideElement(id: string): HTMLElement | null {
  const selector = id.startsWith("@") ? `[data-agent-ref="${CSS.escape(id.slice(1))}"]` : `[data-guide="${CSS.escape(id)}"]`;
  return [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.getClientRects().length > 0) ?? null;
}

export const STUDIO_TOUR: GuideStep[] = [
  { target: "studio.browser", text: "כאן נמצאים כל הצלילים: ההקלטות שלכם, מקצבים, כלי נגינה, מוזיקה ואפקטים. לוחצים להאזנה וגוררים לציר." },
  { target: "studio.timeline", text: "ציר הזמן. כל שורה היא ערוץ. גוררים קליפים, חותכים בקצוות, ולחצן ימני פותח את כל הפעולות." },
  { target: "studio.transport", text: "נגינה, הקלטה, לולאה, קצב ומטרונום, ולצדם כלי העריכה." },
  { target: "studio.inspector", text: "מה שסימנתם נערך כאן: עוצמה, מהירות, גובה, דעיכות ואפקטים." },
  { target: "studio.rack", text: "כאן בונים מקצב: כל שורה היא כלי, וכל ריבוע הוא צעד. לחיצה על נגינה משמיעה את התבנית בלולאה." },
  { target: "studio.piano", text: "עורך התווים, לכתיבת מנגינות ואקורדים." },
  { target: "studio.mixer", text: "המיקסר: עוצמה, איזון, אקולייזר ואפקטים לכל ערוץ, ומאסטר לכל היצירה." },
  { target: "studio.export", text: "בסיום מייצאים ל-WAV, ל-MP3 או לטלפוניה, גם כל ערוץ בנפרד." },
];
