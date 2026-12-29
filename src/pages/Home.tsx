import { Link } from "react-router-dom";
import { AudioLines, Bot, Mic, Music, Podcast } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import TrackCard from "../components/TrackCard";

const START = [
  { to: "/narration", icon: Mic, title: "קריינות", text: "מטקסט להקלטה, עם עשרות קולות וסגנונות הגשה בעברית." },
  { to: "/podcast", icon: Podcast, title: "פודקאסט", text: "דו-שיח בשני קולות, מתסריט שלכם או מנושא." },
  { to: "/music", icon: Music, title: "מוזיקת רקע", text: "מוזיקה לפי מצב רוח או תיאור, באורך שתבחרו." },
  { to: "/editor", icon: AudioLines, title: "אולפן", text: "עריכה רב-ערוצית: חיתוך, אפקטים, מיקס וייצוא." },
];

export default function Home() {
  const { tracks, currentApiKey, elevenKey } = useAppStore();
  return (
    <div className="space-y-10">
      <section className="py-10 sm:py-16 lg:min-h-[46vh] lg:py-24">
        <div className="max-w-xl">
          <h1 className="font-display text-4xl leading-tight text-ink sm:text-5xl">קריינות מקצועית בעברית, מהטקסט ועד המיקס</h1>
          <p className="mt-4 max-w-md text-lg leading-8 text-ink/80">כותבים, מפיקים, עורכים ומוסיפים מוזיקה במקום אחד. או פשוט אומרים לסוכן מה צריך.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/narration" className="btn btn-primary !min-h-12 !px-6 !text-base"><Mic size={18} />הפקת קריינות</Link>
            <button onClick={() => window.dispatchEvent(new Event("voicemaster:agent"))} className="btn glass !min-h-12 !px-6 !text-base text-ink hover:border-brand"><Bot size={18} />פתיחת הסוכן</button>
          </div>
        </div>
      </section>
      {!currentApiKey && !elevenKey && <p className="glass rounded-xl px-5 py-4 leading-7 text-ink">להפקת קריינות נדרש מפתח Gemini אישי, ואפשר ליצור אותו בחינם ב-Google AI Studio. <Link to="/guide/keys" className="font-bold text-brand underline">המדריך ליצירת מפתח</Link></p>}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="כלי העבודה">
        {START.map(({ to, icon: Icon, title, text }) => (
          <Link key={to} to={to} className="glass rounded-xl p-5 transition-colors hover:!border-brand">
            <Icon size={22} className="text-brand" /><h2 className="mt-3 font-bold text-ink">{title}</h2><p className="mt-1 text-sm leading-6 text-mute">{text}</p>
          </Link>
        ))}
      </section>
      {tracks.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between"><h2 className="font-bold text-ink">ממשיכים מכאן</h2><Link to="/history" className="text-sm font-bold text-brand hover:underline">לכל הספרייה</Link></div>
          <div className="grid gap-3 md:grid-cols-2">{tracks.slice(0, 4).map((t) => <TrackCard key={t.id} track={t} />)}</div>
        </section>
      )}
    </div>
  );
}
