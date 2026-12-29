import { Link } from "react-router-dom";
import { AudioLines, Captions, ChevronLeft, FileText, Mic, Music, Podcast, type LucideIcon } from "lucide-react";
import { SERVICES } from "../pages/services/content";
import { PUBLIC } from "../lib/seo";

export const SERVICE_ICONS: Record<string, LucideIcon> = { "/services/hebrew-narration": Mic, "/services/text-to-speech": FileText, "/services/ai-podcast": Podcast, "/services/transcription": Captions, "/services/audio-studio": AudioLines, "/services/background-music": Music };

export function Faq({ items, title = "שאלות נפוצות" }: { items: Array<{ q: string; a: string }>; title?: string }) {
  return <section aria-labelledby="faq"><h2 id="faq" className="font-display text-2xl text-ink">{title}</h2><div className="card mt-4 divide-y divide-line !py-1">{items.map(({ q, a }) => <details key={q} className="group py-3.5"><summary className="flex cursor-pointer list-none items-center gap-3 font-bold text-ink [&::-webkit-details-marker]:hidden"><h3 className="flex-1">{q}</h3><ChevronLeft size={17} className="shrink-0 text-mute transition-transform group-open:-rotate-90" /></summary><p className="mt-2 leading-7 text-mute">{a}</p></details>)}</div></section>;
}
export function ServiceCards({ paths = SERVICES.map((s) => s.path), level: Heading = "h3" }: { paths?: string[]; level?: "h2" | "h3" }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{paths.map((path) => {
      const service = SERVICES.find((s) => s.path === path), Icon = SERVICE_ICONS[path] ?? FileText;
      return <Link key={path} to={path} className="glass rounded-xl p-5 transition-colors hover:!border-brand"><Icon size={22} className="text-brand" /><Heading className="mt-3 font-bold text-ink">{PUBLIC[path].name}</Heading><p className="mt-1 text-sm leading-6 text-mute">{service?.card ?? PUBLIC[path].description}</p></Link>;
    })}</div>
  );
}
/** קישורים פנימיים בתחתית העמודים הציבוריים. */
export function SiteFooter() {
  const link = (to: string, label: string) => <li key={to}><Link to={to} className="text-mute hover:text-ink hover:underline">{label}</Link></li>;
  return (
    <footer className="border-t border-line bg-surface/80 px-4 pb-24 pt-8 text-sm sm:px-6 lg:pb-8">
      <div className="mx-auto grid max-w-6xl gap-8 sm:grid-cols-2 lg:grid-cols-4">
        <div><p className="font-display text-lg text-ink">מאסטר קול</p><p className="mt-1.5 leading-6 text-mute">אתר קריינות מתקדם מבית אריה AI. <span dir="ltr">VoiceMaster</span></p></div>
        <nav aria-label="שירותים"><p className="mb-2 font-bold text-ink">שירותים</p><ul className="space-y-1.5">{SERVICES.map((s) => link(s.path, PUBLIC[s.path].name))}</ul></nav>
        <nav aria-label="כלי העבודה באתר"><p className="mb-2 font-bold text-ink">מתחילים לעבוד</p><ul className="space-y-1.5">{SERVICES.filter((s, i, all) => all.findIndex((x) => x.cta.to === s.cta.to) === i).map((s) => link(s.cta.to, s.cta.label))}</ul></nav>
        <nav aria-label="מידע על האתר"><p className="mb-2 font-bold text-ink">מידע</p><ul className="space-y-1.5">{link("/guide/keys", "מדריך מפתחות")}{link("/about", "אודות")}{link("/updates", "עדכונים")}{link("/contact", "יצירת קשר")}</ul></nav>
      </div>
    </footer>
  );
}
