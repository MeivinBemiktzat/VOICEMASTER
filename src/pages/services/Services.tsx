import { Link, useLocation } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Faq, SERVICE_ICONS, ServiceCards } from "../../components/Public";
import { PUBLIC } from "../../lib/seo";
import { serviceAt } from "./content";
import NotFound from "../NotFound";

const Trail = ({ name }: { name?: string }) => <nav aria-label="מיקום באתר" className="mb-4 text-sm text-mute"><ol className="flex flex-wrap gap-1.5"><li><Link to="/" className="hover:text-ink hover:underline">דף הבית</Link></li><li aria-hidden="true">/</li>{name ? <><li><Link to="/services" className="hover:text-ink hover:underline">השירותים</Link></li><li aria-hidden="true">/</li><li aria-current="page" className="text-ink">{name}</li></> : <li aria-current="page" className="text-ink">השירותים</li>}</ol></nav>;

export function ServicesHub() {
  return (
    <div>
      <Trail />
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">השירותים של מאסטר קול</h1>
      <p className="mt-4 max-w-2xl text-lg leading-8 text-ink/85">כל שלב בעבודה עם קול נמצא כאן: כתיבה, הקראה, הקלטה, עריכה ותמלול. אפשר להשתמש בכל כלי לבדו, או לעבור מאחד לשני בלי להוריד ולהעלות קבצים.</p>
      <div className="mt-8"><ServiceCards level="h2" /></div>
      <section className="mt-12 max-w-3xl"><h2 className="font-display text-2xl text-ink">מאיפה כדאי להתחיל</h2>
        <ul className="mt-4 space-y-3 leading-7 text-ink/80">
          <li><b className="text-ink">יש לכם טקסט:</b> התחילו <Link className="font-bold text-brand underline" to="/services/hebrew-narration">בקריינות בעברית</Link>, וקראו את <Link className="font-bold text-brand underline" to="/services/text-to-speech">המדריך להכנת טקסט להקראה</Link>.</li>
          <li><b className="text-ink">יש לכם רעיון בלבד:</b> <Link className="font-bold text-brand underline" to="/services/ai-podcast">פודקאסט מנושא</Link> ייתן לכם טיוטה לעבוד עליה.</li>
          <li><b className="text-ink">יש לכם הקלטה:</b> העלו אותה <Link className="font-bold text-brand underline" to="/services/audio-studio">לאולפן</Link> לעריכה, או הפכו אותה לטקסט <Link className="font-bold text-brand underline" to="/services/transcription">בתמלול</Link>.</li>
        </ul>
      </section>
    </div>
  );
}

export default function ServicePage() {
  const { pathname } = useLocation(), path = pathname.replace(/\/+$/, ""), service = serviceAt(path);
  if (!service) return <NotFound />;
  const Icon = SERVICE_ICONS[path];
  return (
    <article>
      <Trail name={PUBLIC[path].name} />
      <header className="grid items-center gap-8 lg:grid-cols-[1.05fr_1fr]">
        <div>
          <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">{service.h1}</h1>
          <p className="mt-4 text-lg leading-8 text-ink/85">{service.lead}</p>
          <div className="mt-6 flex flex-wrap gap-3"><Link to={service.cta.to} className="btn btn-primary !min-h-12 !px-6 !text-base"><Icon size={18} />{service.cta.label}</Link><Link to="/guide/keys" className="btn glass !min-h-12 !px-6 !text-base text-ink hover:border-brand">איך מתחילים</Link></div>
        </div>
        <img src={service.image.src} alt={service.image.alt} width={1200} height={750} className="h-auto w-full rounded-xl border border-line shadow-lift" />
      </header>
      <div className="mt-14 space-y-12">
        {service.blocks.map((b) => (
          <section key={b.title}>
            <h2 className="font-display text-2xl text-ink">{b.title}</h2>
            <div className="mt-3 max-w-3xl leading-8 text-ink/80">{b.body}</div>
            {b.items && <div className="mt-5 grid gap-x-8 gap-y-6 sm:grid-cols-2">{b.items.map((item) => <div key={item.title} className="border-s-2 border-brand/50 ps-4"><h3 className="font-bold text-ink">{item.title}</h3><p className="mt-1 leading-7 text-ink/80">{item.text}</p></div>)}</div>}
            {b.steps && <ol className="mt-5 max-w-3xl space-y-3">{b.steps.map((step, i) => <li key={i} className="flex gap-3 leading-7 text-ink"><span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-brand/15 text-xs font-bold text-brand">{i + 1}</span><span className="min-w-0">{step}</span></li>)}</ol>}
          </section>
        ))}
        <div className="max-w-3xl"><Faq items={service.faq} /></div>
        <section><div className="mb-4 flex items-center justify-between gap-3"><h2 className="font-display text-2xl text-ink">ממשיכים מכאן</h2><Link to="/services" className="inline-flex items-center gap-1 text-sm font-bold text-brand hover:underline">לכל השירותים<ArrowLeft size={15} /></Link></div><ServiceCards paths={service.related} /></section>
      </div>
    </article>
  );
}
