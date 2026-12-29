/** נקודת הכניסה של הבנייה הסטטית: מחזירה לכל עמוד ציבורי את ה-HTML ואת תגי ה-head. רץ ב-Node, לא בדפדפן. */
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import { Bot, Menu as MenuIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { Brand } from "./components/Brand";
import { EXTRA, MORE, WORK, type Item } from "./components/nav";
import { SiteFooter } from "./components/Public";
import { BRAND, BRAND_EN, PUBLIC, SITE, metaOf } from "./lib/seo";
import About from "./pages/About";
import { HomeView } from "./pages/Home";
import { KeysGuideView } from "./pages/KeysGuide";
import NotFound from "./pages/NotFound";
import ServicePage, { ServicesHub } from "./pages/services/Services";
import { HOME_FAQ, serviceAt } from "./pages/services/content";

export { APP, PUBLIC, SITE } from "./lib/seo";

/** אותה מסגרת כמו Layout, בלי מצב ובלי נתוני משתמש, כדי שהעמוד לא יזוז כשהאתר עולה. */
function Frame({ path, children }: { path: string; children: ReactNode }) {
  const item = ({ to, label, icon: Icon }: Item) => <Link key={to} to={to} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold ${path === to ? "bg-brand/15 text-brand" : "text-mute"}`}><Icon size={19} className="shrink-0" />{label}</Link>;
  return (
    <div className="flex min-h-dvh">
      <div className="backdrop" data-view={path === "/" ? "home" : "work"} aria-hidden="true" />
      <aside className="sticky top-0 z-30 hidden h-dvh w-60 shrink-0 flex-col border-e border-line bg-surface/90 p-3 lg:flex">
        <Link to="/" className="mb-4 flex items-center gap-2 px-1 py-1" aria-label="מאסטר קול, דף הבית"><img src="/voicemaster-logo.png" alt="" className="h-9 w-11 object-contain" /><Brand /></Link>
        <Link to="/agent" className="mb-4 flex items-center gap-3 rounded-lg bg-brand px-3 py-2.5 text-sm font-bold text-onbrand"><Bot size={19} className="shrink-0" />הסוכן האישי</Link>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto"><nav className="space-y-1" aria-label="כלי העבודה">{[...WORK, ...EXTRA].map(item)}</nav><nav className="mt-4 space-y-1 border-t border-line pt-4" aria-label="מידע">{MORE.map(item)}</nav></div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex items-center gap-1 border-b border-line bg-surface px-3 py-2 lg:hidden"><Link to="/" className="flex min-w-0 flex-1 items-center gap-2"><img src="/voicemaster-logo.png" alt="" className="h-8 w-10 object-contain" /><span className="truncate font-display text-lg text-ink">{BRAND}</span></Link><Link to="/agent" className="btn btn-primary !min-h-9 !px-3"><Bot size={17} />הסוכן</Link><Link to="/services" className="btn-icon" aria-label="השירותים"><MenuIcon size={20} /></Link></header>
        <main id="content" className="page mx-auto w-full max-w-6xl flex-1 px-4 pb-12 pt-6 outline-none sm:px-6 lg:pb-12 lg:pt-9">{children}</main>
        <SiteFooter />
      </div>
    </div>
  );
}
const PAGES: Record<string, ReactNode> = { "/": <HomeView tracks={[]} needsKey={false} />, "/services": <ServicesHub />, "/guide/keys": <KeysGuideView has={{}} />, "/about": <About /> };
export function render(path: string): string {
  const page = path === "/404" ? <NotFound /> : PAGES[path] ?? <ServicePage />;
  return renderToStaticMarkup(<StaticRouter location={path}><Frame path={path}>{page}</Frame></StaticRouter>);
}

const escape = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function structured(path: string) {
  const page = PUBLIC[path], url = SITE + path, home = `${SITE}/`, faq = path === "/" ? HOME_FAQ : serviceAt(path)?.faq;
  const trail = [["/", PUBLIC["/"].name], ...(page.parent ? [[page.parent, PUBLIC[page.parent].name]] : []), [path, page.name]];
  return { "@context": "https://schema.org", "@graph": [
    { "@type": "Organization", "@id": `${home}#organization`, name: BRAND, alternateName: BRAND_EN, url: home, logo: `${SITE}/icon-512.png` },
    { "@type": "WebSite", "@id": `${home}#website`, name: BRAND, alternateName: BRAND_EN, url: home, inLanguage: "he", publisher: { "@id": `${home}#organization` } },
    { "@type": path === "/about" ? "AboutPage" : "WebPage", "@id": `${url}#page`, url, name: page.title, description: page.description, inLanguage: "he", isPartOf: { "@id": `${home}#website` }, dateModified: page.updated },
    ...(path === "/" ? [{ "@type": "WebApplication", "@id": `${home}#app`, name: BRAND, alternateName: BRAND_EN, url: home, description: page.description, inLanguage: "he", applicationCategory: "MultimediaApplication", operatingSystem: "Any", browserRequirements: "Requires JavaScript", image: `${SITE}/og-image.jpg`, publisher: { "@id": `${home}#organization` }, featureList: Object.values(PUBLIC).filter((p) => p.parent).map((p) => p.name) }]
      : [{ "@type": "BreadcrumbList", itemListElement: trail.map(([to, name], i) => ({ "@type": "ListItem", position: i + 1, name, item: SITE + to })) }]),
    ...(faq ? [{ "@type": "FAQPage", "@id": `${url}#faq`, mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }] : []),
  ] };
}
export function head(path: string, verification?: string): string {
  const meta = metaOf(path), image = `${SITE}/og-image.jpg`;
  const tags = [`<title>${escape(meta.title)}</title>`, `<meta name="description" content="${escape(meta.description)}" />`, `<meta name="robots" content="${meta.index ? "index, follow, max-image-preview:large" : "noindex, follow"}" />`];
  if (verification) tags.push(`<meta name="google-site-verification" content="${escape(verification)}" />`);
  if (meta.canonical) {
    tags.push(`<link rel="canonical" href="${meta.canonical}" />`);
    for (const [k, v] of [["og:type", "website"], ["og:site_name", BRAND], ["og:locale", "he_IL"], ["og:title", meta.title], ["og:description", meta.description], ["og:url", meta.canonical], ["og:image", image], ["og:image:width", "1200"], ["og:image:height", "630"], ["og:image:alt", "מאסטר קול, אתר קריינות מתקדם מבית אריה AI"]]) tags.push(`<meta property="${k}" content="${escape(v)}" />`);
    for (const [k, v] of [["twitter:card", "summary_large_image"], ["twitter:title", meta.title], ["twitter:description", meta.description], ["twitter:image", image]]) tags.push(`<meta name="${k}" content="${escape(v)}" />`);
    tags.push(`<script type="application/ld+json">${JSON.stringify(structured(path)).replace(/</g, "\\u003c")}</script>`);
  }
  return tags.join("\n    ");
}
