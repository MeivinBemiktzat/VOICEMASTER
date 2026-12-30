import { Link } from "react-router-dom";
import { Users } from "lucide-react";
import { PageHeader } from "../components/ui";
import { ABOUT, CREATORS } from "../lib/siteInfo";

const SECTIONS = [
  { title: "מה עושים כאן", text: ABOUT.what }, { title: "מפתחות אישיים", text: ABOUT.keys }, { title: "מה נשמר בדפדפן", text: ABOUT.local }, { title: "מה נשמר בשרת", text: ABOUT.server },
  { title: "משוב על תשובות הסוכן", text: ABOUT.feedback }, { title: "סיסמאות ומפתחות", text: ABOUT.secrets }, { title: "מאגר הצלילים", text: ABOUT.sounds },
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
          {CREATORS.map((c) => <div key={c.name} className="rounded-xl bg-soft/60 p-4"><h3 className="mb-2 font-black text-ink">{c.name}</h3><div className="flex flex-col gap-2 text-sm font-bold">{c.links.map(([label, href]) => <a key={href} className="text-brand hover:underline" href={href} {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>{label}</a>)}</div></div>)}
        </div>
      </div>
    </div>
  );
}
