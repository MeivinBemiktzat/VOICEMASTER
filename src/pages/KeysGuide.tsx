import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { GoogleKey } from "../components/Google";
import { PageHeader } from "../components/ui";

const A = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-brand underline">{children}<ExternalLink size={12} /></a>;
interface Guide { id: string; name: string; use: string; price: string; open: { href: string; label: string }; steps: ReactNode[]; problems: Array<[string, ReactNode]> }
const GUIDES: Guide[] = [
  {
    id: "gemini", name: "Gemini", use: "קריינות, פודקאסט, כתיבה, הסוכן, מוזיקה לפי תיאור ותמלול. זה המפתח שמומלץ להתחיל איתו.", price: "יש מכסה חינמית יומית. Google מסירה את המגבלה כשמחברים לפרויקט אמצעי תשלום.",
    open: { href: "https://aistudio.google.com/apikey", label: "פתיחת עמוד המפתחות של Google" },
    steps: [<>פתחו את <A href="https://aistudio.google.com/apikey">עמוד המפתחות ב-AI Studio</A> והתחברו עם חשבון Google.</>, "אשרו את תנאי השימוש, אם מוצג מסך כזה.", <>לחצו על <b dir="ltr">Create API key</b>. אם Google מבקשת פרויקט, בחרו אחד קיים או צרו חדש.</>, "העתיקו את המפתח. הוא מתחיל בדרך כלל ב-AQ. או ב-AIza.", <>הדביקו אותו <Link to="/settings/keys" className="font-bold text-brand underline">בעמוד המפתחות באתר</Link> ולחצו על הוספה. המערכת בודקת אותו מיד.</>],
    problems: [["לא ניתן ליצור פרויקט, כי הגעתם למכסת הפרויקטים", <>בחרו פרויקט קיים במקום ליצור חדש, או <A href="https://console.cloud.google.com/cloud-resource-manager">מחקו פרויקטים ישנים</A>. המקום מתפנה אחרי כ-30 יום.</>], ["המפתח נדחה מיד אחרי שנוצר", "מפתח חדש מתחיל לפעול לפעמים רק אחרי דקה. המתינו ונסו שוב."], ["הגעתם למגבלה היומית", <>המכסה מתחדשת בכל בוקר, בסביבות 10:00 בשעון ישראל. את המכסה שלכם רואים <A href="https://aistudio.google.com/rate-limit">בעמוד המגבלות</A>.</>], ["AI Studio לא נפתח", "ודאו שהחשבון של בגיר, ושהרשת או הסינון אצלכם מאשרים את הכתובת aistudio.google.com."]],
  },
  {
    id: "elevenlabs", name: "ElevenLabs", use: "קולות טבעיים במיוחד, מוזיקה, אפקטים לפי תיאור, החלפת קול וניקוי רעש. ספק נוסף, לא חובה.", price: "יש תוכנית חינמית עם מכסת קרדיטים חודשית. חלק מהיכולות, כמו מוזיקה, דורשות תוכנית בתשלום.",
    open: { href: "https://elevenlabs.io/app/settings/api-keys", label: "פתיחת עמוד המפתחות של ElevenLabs" },
    steps: [<>היכנסו ל-<A href="https://elevenlabs.io/app/settings/api-keys">עמוד המפתחות של ElevenLabs</A> והירשמו או התחברו.</>, <>לחצו על <b dir="ltr">Create API Key</b> ותנו למפתח שם, למשל מאסטר קול.</>, <>אם המפתח מוגבל להרשאות, אפשרו: <span dir="ltr">Text to Speech, Speech to Speech, Speech to Text, Sound Effects, Audio Isolation, Music, Voices (Read), Models (Read), User (Read)</span>.</>, "העתיקו את המפתח. הוא מוצג פעם אחת בלבד, ומתחיל ב-sk_.", <>הדביקו אותו <Link to="/settings/keys" className="font-bold text-brand underline">בעמוד המפתחות באתר</Link>. הקולות והמודלים ייטענו לבד.</>],
    problems: [["המפתח נשמר אבל אין קולות", "למפתח חסרה הרשאה לקריאת קולות. ערכו אותו ב-ElevenLabs והוסיפו Voices (Read)."], ["נגמרו הקרדיטים", <>היתרה מוצגת <Link to="/settings/usage" className="font-bold text-brand underline">בעמוד השימוש</Link>, יחד עם תאריך החידוש.</>], ["הקול נחסם בתוכנית החינמית", "חלק מהקולות שבספרייה זמינים ב-API רק בתוכנית בתשלום. בחרו קול מובנה."]],
  },
  {
    id: "groq", name: "Groq", use: "תמלול בלבד, מהיר מאוד, במודל Whisper. ספק נוסף, לא חובה.", price: "יש מכסה חינמית. במפתח בתשלום המחיר הוא סנטים בודדים לשעת הקלטה.",
    open: { href: "https://console.groq.com/keys", label: "פתיחת עמוד המפתחות של Groq" },
    steps: [<>היכנסו ל-<A href="https://console.groq.com/keys">עמוד המפתחות של Groq</A> (עם Q בסוף) והתחברו.</>, <>לחצו על <b dir="ltr">Create API Key</b> ותנו למפתח שם.</>, "העתיקו את המפתח. הוא מוצג פעם אחת בלבד, ומתחיל ב-gsk_.", <>הדביקו אותו <Link to="/settings/keys" className="font-bold text-brand underline">בעמוד המפתחות באתר</Link>.</>, <>בחרו ב-Groq כמנוע התמלול <Link to="/settings/models" className="font-bold text-brand underline">בעמוד המודלים</Link> או <Link to="/tools" className="font-bold text-brand underline">בעמוד התמלול</Link>.</>],
    problems: [["המפתח אינו מתאים", "ודאו שנכנסתם ל-Groq ולא ל-Grok. אלה שתי חברות שונות."], ["הגעתם למגבלת השימוש", "המכסה מתחדשת לפי שעה ולפי יום. אפשר לעבור בינתיים לתמלול במכשיר, בלי מפתח."]],
  },
];

export default function KeysGuide() {
  const store = useAppStore();
  return <KeysGuideView has={{ gemini: !!store.currentApiKey, elevenlabs: !!store.elevenKey, groq: !!store.groqKey }} google={<GoogleKey />} />;
}
export function KeysGuideView({ has, google }: { has: Record<string, boolean>; google?: ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl" data-guide="guide.keys">
      <PageHeader title="מדריך ליצירת מפתחות" text="מפתח API הוא קוד אישי שמחבר את האתר לספק. מפתח אחד של Gemini מספיק כדי להתחיל." />
      <nav className="mb-5 flex flex-wrap gap-2" aria-label="ספקים">{GUIDES.map((g) => <a key={g.id} href={`#${g.id}`} className="btn btn-outline">{g.name}</a>)}</nav>
      <div className="space-y-5">
        {GUIDES.map((g) => (
          <section key={g.id} id={g.id} className="card scroll-mt-20" aria-labelledby={`${g.id}-title`}>
            <div className="flex flex-wrap items-center gap-3"><h2 id={`${g.id}-title`} className="font-display text-xl text-ink">{g.name}</h2>{has[g.id] && <span className="text-sm font-bold text-ok">מפתח מוגדר</span>}</div>
            <p className="mt-1.5 text-sm leading-6 text-ink">{g.use}</p><p className="mt-1 text-sm leading-6 text-mute">{g.price}</p>
            {g.id === "gemini" && google}
            <ol className="mt-4 space-y-2.5">{g.steps.map((s, i) => <li key={i} className="flex gap-3 text-sm leading-7 text-ink"><span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-brand/15 text-xs font-bold text-brand">{i + 1}</span><span className="min-w-0">{s}</span></li>)}</ol>
            <div className="mt-4 flex flex-wrap gap-2"><a className="btn btn-primary" href={g.open.href} target="_blank" rel="noreferrer">{g.open.label}<ExternalLink size={15} /></a><Link className="btn btn-quiet" to="/settings/keys">הדבקת המפתח באתר</Link></div>
            <div className="mt-5 border-t border-line pt-3"><h3 className="mb-1 text-sm font-bold text-ink">אם משהו לא עובד</h3>{g.problems.map(([q, a]) => <details key={q} className="border-b border-line/60 py-2 last:border-0"><summary className="cursor-pointer text-sm font-medium text-ink">{q}</summary><p className="mt-1.5 text-sm leading-6 text-mute">{a}</p></details>)}</div>
          </section>
        ))}
        <section className="card"><h2 className="font-bold text-ink">שמירה על המפתחות</h2><p className="mt-1.5 text-sm leading-7 text-mute">מפתח הוא כמו סיסמה: אל תשלחו אותו לאף אחד ואל תפרסמו אותו. המפתחות נשמרים רק בדפדפן הזה, ולכן במחשב אחר צריך להדביק אותם שוב. אם מפתח נחשף, מחקו אותו אצל הספק וצרו חדש. הסוכן של האתר אינו קורא מפתחות ולא יבקש אותם מכם.</p></section>
      </div>
    </div>
  );
}
