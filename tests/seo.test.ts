import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP, HOME_TITLE, PUBLIC, metaOf } from "../src/lib/seo";
import { SERVICES } from "../src/pages/services/content";
import { podcastRecord, TITLES_SINCE } from "../src/lib/podcastLog";
import { csvCell } from "../src/components/AdminPodcasts";

const vercel = JSON.parse(readFileSync("vercel.json", "utf8")), app = readFileSync("src/App.tsx", "utf8");
const routes = [...app.matchAll(/path="([^"]+)"/g)].map((m) => m[1]).filter((r) => r !== "*");
const shell = vercel.rewrites.filter((r: any) => r.destination === "/app.html").map((r: any) => new RegExp(`^${r.source.replace(/:\w+/g, "[^/]+")}$`));

describe("עמודים ומנועי חיפוש", () => {
  it("כל נתיב באתר מוגש ישירות מ-Vercel, ואף עמוד ציבורי לא מוחלף במעטפת", () => {
    for (const route of routes) { const path = route.replace(":category", "keys"); if (route === "/services/:service") continue; expect(path in PUBLIC || shell.some((r: RegExp) => r.test(path)), route).toBe(true); }
    for (const path of Object.keys(PUBLIC)) expect(shell.some((r: RegExp) => r.test(path)), path).toBe(false);
    expect(shell.some((r: RegExp) => r.test("/no-such-page"))).toBe(false);
  });
  it("לכל עמוד ציבורי כותרת ותיאור ייחודיים ובאורך סביר, והכותרת הראשית כפי שנקבעה", () => {
    const pages = Object.values(PUBLIC);
    expect(PUBLIC["/"].title).toBe("מאסטר קול - אתר קריינות מתקדם מבית אריה AI"); expect(HOME_TITLE).toBe(PUBLIC["/"].title);
    expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length); expect(new Set(pages.map((p) => p.description)).size).toBe(pages.length);
    for (const p of pages) { expect(p.title.length, p.title).toBeLessThanOrEqual(75); expect(p.description.length, p.title).toBeGreaterThan(80); expect(p.description.length, p.title).toBeLessThanOrEqual(170); }
  });
  it("עמודי עבודה, חשבון וניהול וגם כתובת שגויה אינם לאינדקס", () => {
    for (const path of [...Object.keys(APP), "/settings/keys", "/services/none", "/admin/x", "/constructor"]) { expect(metaOf(path).index, path).toBe(false); expect(metaOf(path).canonical, path).toBeUndefined(); }
    expect(metaOf("/about/")).toMatchObject({ index: true, canonical: "https://voicemaster-studio.vercel.app/about" });
  });
  it("לכל שירות עמוד, וכל הקישורים הפנימיים קיימים", () => {
    expect(SERVICES.map((s) => s.path).sort()).toEqual(Object.keys(PUBLIC).filter((p) => p.startsWith("/services/")).sort());
    for (const s of SERVICES) { expect(routes).toContain(s.cta.to); for (const r of s.related) expect(PUBLIC).toHaveProperty([r]); expect(() => readFileSync(`public${s.image.src}`)).not.toThrow(); }
  });
});
describe("דיווח על פודקאסט", () => {
  const track = { id: "12345678", createdAt: TITLES_SINCE + 1, duration: 60, voice: "Charon / Puck", style: "podcast", sourceText: "יוסי: שלום\nדוד: ברכה", model: "gemini-3.8-flash-tts", title: "פרק" };
  it("התסריט לא נשלח, והכותרת נשלחת רק מהמועד שבו הדבר פורסם", () => {
    expect(podcastRecord(track, true)).toMatchObject({ provider: "gemini", turns: 2, title: "פרק", voices: ["Charon", "Puck"] });
    expect(JSON.stringify(podcastRecord(track, true))).not.toContain("ברכה"); expect(podcastRecord({ ...track, createdAt: TITLES_SINCE - 1 }, true)).not.toHaveProperty("title");
  });
  it("מי שכיבה שיתוף נרשם בלי פרטים", () => expect(Object.keys(podcastRecord(track, false)).sort()).toEqual(["characters", "createdAt", "duration", "id", "provider"]));
  it("נוסחה בקובץ CSV מנוטרלת", () => { expect(csvCell("=1+1")).toBe('"\'=1+1"'); expect(csvCell('א"ב')).toBe('"א""ב"'); });
});
