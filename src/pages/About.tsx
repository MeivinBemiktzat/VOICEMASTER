import { Link } from "react-router-dom";
import { Users } from "lucide-react";
import { PageHeader } from "../components/ui";

const SECTIONS = [
  { title: "מה עושים כאן", text: "מאסטר קול, ובאנגלית VoiceMaster, הוא אתר קריינות בעברית מבית אריה AI. כותבים טקסט, בוחרים קול ומפיקים הקלטה או פודקאסט באמצעות מודלי הקול של Google ושל ElevenLabs, מוסיפים מוזיקה ועורכים הכול באולפן רב-ערוצי בדפדפן. הסוכן האישי יכול לבצע את כל אלה בשבילכם לפי בקשה בכתב או בדיבור." },
  { title: "מפתחות אישיים", text: "ההפקה פועלת עם מפתח אישי של Gemini או של ElevenLabs, ואפשר לתמלל גם עם מפתח של Groq. המפתחות נשמרים בדפדפן שלכם, וכל מפתח נשלח רק לספק שלו. אפשר לשמור כמה מפתחות Gemini, וכשאחד מגיע למגבלת השימוש המערכת עוברת לבא." },
  { title: "איפה הדברים נשמרים", text: "ההקלטות, הפרויקטים והטיוטות נשמרים בדפדפן הזה בלבד, ונשארים גם אחרי רענון וסגירה. הם לא עוברים למחשב אחר, וניקוי נתוני הגלישה מוחק אותם, לכן הורידו עותק של עבודה חשובה. בשרת שלנו נשמרים פרטי החשבון, הפניות, התגובות ונתוני שימוש כמו מספר ההפקות, המודל והאורך, בלי הטקסטים, ההקלטות והמפתחות. על כל פודקאסט נרשמים גם הכותרת, התאריך, הקולות, הסגנון והעלות המשוערת, והרישום נשאר גם אם מוחקים את ההקלטה מהדפדפן. אפשר לכבות את הנתונים המפורטים בהגדרות, ואז נרשמים על פודקאסט רק התאריך, האורך, הספק ומספר התווים. הסיסמה למערכת הטלפונית אינה נשמרת." },
];

export default function About() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="אודות מאסטר קול" />
      <div className="mb-8 space-y-6">
        {SECTIONS.map((s) => <section key={s.title}><h2 className="font-bold text-ink">{s.title}</h2><p className="mt-1.5 leading-7 text-mute">{s.text}</p></section>)}
        <div className="flex flex-wrap gap-2"><Link to="/services" className="btn btn-primary">השירותים שלנו</Link><Link to="/settings/keys" className="btn btn-outline">להגדרות ולמפתחות</Link></div>
      </div>
      <div className="card">
        <div className="mb-3 flex items-center gap-2 text-brand"><Users size={19}/><h2 className="text-base font-black text-ink">היוצרים של מאסטר קול</h2></div>
        <p className="text-sm leading-7 text-mute">מאסטר קול נבנה בהשקעה רבה, עם מחשבה על כל פרט בחוויית השימוש — מתכנון הממשק ועיצובו, דרך פיתוח כלי הקריינות, הפודקאסט ועריכת האודיו, ועד לבדיקות, שיפורים ותוספות שנועדו להפוך את העבודה עם קול ושמע לנוחה, מקצועית ונגישה. האתר נבנה על ידי <strong className="text-ink">אריה AI</strong> ו<strong className="text-ink">מייבין במקצת</strong>, בשיתוף פעולה ובמסירות ליצירת סביבת עבודה עשירה ושימושית.</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl bg-soft/60 p-4"><h3 className="mb-2 font-black text-ink">אריה AI</h3><div className="flex flex-col gap-2 text-sm font-bold"><a className="text-brand hover:underline" href="https://mitmachim.top/user/%D7%90%D7%A8%D7%99%D7%94-ai" target="_blank" rel="noreferrer">אריה AI במתמחים טופ</a><a className="text-brand hover:underline" href="https://f2.freeivr.co.il/user/%D7%90%D7%A8%D7%99%D7%94-ai" target="_blank" rel="noreferrer">אריה AI בפורום ימות</a><a className="text-brand hover:underline" href="mailto:a0733641352@gmail.com">יצירת קשר במייל</a></div></div>
          <div className="rounded-xl bg-soft/60 p-4"><h3 className="mb-2 font-black text-ink">מייבין במקצת</h3><div className="flex flex-col gap-2 text-sm font-bold"><a className="text-brand hover:underline" href="https://mitmachim.top/user/%D7%9E%D7%99%D7%99%D7%91%D7%99%D7%9F-%D7%91%D7%9E%D7%A7%D7%A6%D7%AA" target="_blank" rel="noreferrer">מייבין במקצת במתמחים טופ</a><a className="text-brand hover:underline" href="https://f2.freeivr.co.il/user/%D7%9E%D7%99%D7%99%D7%91%D7%99%D7%9F-%D7%91%D7%9E%D7%A7%D7%A6%D7%AA" target="_blank" rel="noreferrer">מייבין במקצת בפורום ימות</a><a className="text-brand hover:underline" href="mailto:y15761576@gmail.com">יצירת קשר במייל</a></div></div>
        </div>
      </div>
    </div>
  );
}
