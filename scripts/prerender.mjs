// רץ אחרי vite build: כותב קובץ HTML מלא לכל עמוד ציבורי, מעטפת לעמודי העבודה, עמוד 404, מפת אתר ו-robots.txt.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), dist = join(root, "dist"), temp = join(root, "node_modules", ".prerender");
await build({ root, logLevel: "warn", build: { ssr: "src/prerender.tsx", outDir: temp, emptyOutDir: true, copyPublicDir: false } });
const { render, head, PUBLIC, SITE } = await import(pathToFileURL(join(temp, "prerender.js")).href);

const template = await readFile(join(dist, "index.html"), "utf8"), block = /<!-- seo[\s\S]*?<!-- \/seo -->/, mount = '<div id="root"></div>';
if (!block.test(template) || !template.includes(mount)) throw new Error("index.html changed: the seo block or the root element is missing");
// קוד האימות של Search Console גלוי לכל מבקר ואינו סוד. אפשר לתת אותו כמשתנה סביבה במקום כקובץ.
const verification = process.env.GOOGLE_SITE_VERIFICATION?.trim() || undefined;
// פונקציות החלפה, כדי שסימני $ בתוכן לא יפורשו כהוראות.
const page = (path, html) => template.replace(block, () => head(path, verification)).replace(mount, () => `<div id="root">${html}</div>`);
const save = async (file, text) => { const target = join(dist, file); await mkdir(dirname(target), { recursive: true }); await writeFile(target, text); };

const paths = Object.keys(PUBLIC);
for (const path of paths) {
  const html = render(path);
  if ((html.match(/<h1[ >]/g) ?? []).length !== 1) throw new Error(`${path}: expected exactly one h1`);
  await save(path === "/" ? "index.html" : `${path.slice(1)}/index.html`, page(path, html));
}
await save("app.html", page("/app", ""));
await save("404.html", page("/404", render("/404")));
await save("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((path) => `  <url><loc>${SITE}${path}</loc><lastmod>${PUBLIC[path].updated}</lastmod></url>`).join("\n")}\n</urlset>\n`);
// עמודי העבודה מסומנים noindex בתוך העמוד. הם לא נחסמים כאן, כי מנוע חיפוש חייב לקרוא את העמוד כדי לראות את הסימון.
await save("robots.txt", `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`);
await rm(temp, { recursive: true, force: true });
console.log(`prerendered ${paths.length} pages, app.html, 404.html, sitemap.xml, robots.txt`);
