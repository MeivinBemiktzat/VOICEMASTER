import { describe, expect, it, vi } from "vitest";

const store: Record<string, string> = {};
vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } });
const { listDirections, parseDirections, stripDirections } = await import("../src/lib/audio/directions");
const { ownWords } = await import("../src/lib/agent/ownWords");
const { thinHistory } = await import("../src/lib/agent/agent");
const { titleFrom } = await import("../src/lib/agent/chatDb");
const { BUFFER_TYPES, EFFECTS, sanitizeNodes } = await import("../src/lib/studio/effects") as any;
const dsp = await import("../src/lib/studio/dsp");
const spectral = await import("../src/lib/studio/spectral");
const { addEvents, cleanEvents, emptyDay, lastDays, percentile } = await import("../api/_lib/analytics");
const { act, filePath, folderPath, publicSession, readUpload, textPath, upload, yemot } = await import("../api/_lib/yemot");
const { advance, explain } = await import("../api/_lib/googleKeys");

describe("הנחיות קוליות בסוגריים", () => {
  it("חלות על הטקסט שאחריהן עד ההנחיה הבאה, ואינן מוקראות", () => {
    const parts = parseDirections("שלום לכולם. [דרמטי] הרגע הגיע. [לוחש] אל תגלו. [רגיל] תודה.");
    expect(parts.map((p) => [p.name, p.text])).toEqual([["", "שלום לכולם."], ["דרמטי", "הרגע הגיע."], ["לוחש", "אל תגלו."], ["", "תודה."]]);
    expect(parts[1].style).toContain("dramatic"); expect(parts[3].style).toBe("");
    expect(parts.some((p) => /[\[\]]/.test(p.text))).toBe(false);
  });
  it("הנחיה חופשית נתמכת, מספר בסוגריים נשאר טקסט, וטקסט בלי הנחיות לא משתנה", () => {
    const [free] = parseDirections("[כמו קריין רדיו] בוקר טוב");
    expect(free.style).toContain("כמו קריין רדיו"); expect(free.text).toBe("בוקר טוב");
    expect(stripDirections("ראו הערה [1] כאן")).toBe("ראו הערה [1] כאן"); expect(listDirections("[1]")).toEqual([]);
    expect(parseDirections("משפט רגיל.")).toMatchObject([{ text: "משפט רגיל.", style: "" }]);
  });
  it("לכל ספק הסימון שלו, ומודל בלי תגים לא מקבל סוגריים", () => {
    const text = "רגע [הפסקה ארוכה] ממשיכים";
    expect(parseDirections(text, "gemini")[0].text).toContain("<long pause>");
    expect(parseDirections(text, "eleven")[0].text).toContain("[long pause]");
    expect(parseDirections(text, "none")[0].text).not.toMatch(/[\[<]/);
  });
});

describe("סוכן", () => {
  it("פנייה לניהול נשלחת רק במילים של המשתמש, כולל השורות שלו", () => {
    const written = ["תשלח לניהול: הנגן  נתקע\nכשאני לוחץ פעמיים"];
    expect(ownWords("הנגן נתקע כשאני לוחץ פעמיים", written)).toBe("הנגן  נתקע\nכשאני לוחץ פעמיים");
    expect(ownWords("שלום רב, הנגן אינו פועל כראוי", written)).toBeNull(); expect(ownWords(" ", written)).toBeNull();
  });
  it("תוצאות ישנות מקוצרות, האחרונות נשארות, והמקור לא משתנה", () => {
    const turn = (i: number) => [{ role: "user", parts: [{ text: `${i}` }] }, { role: "model", parts: [{ functionCall: { name: "x" } }] }, { role: "user", parts: [{ functionResponse: { name: "x", response: { a: "y".repeat(3000) } } }] }];
    const list = [0, 1, 2, 3].flatMap(turn), before = JSON.stringify(list), thin = thinHistory(list);
    expect(thin).toHaveLength(list.length); expect(JSON.stringify(thin[2]).length).toBeLessThan(700); expect(thin[11]).toEqual(list[11]); expect(JSON.stringify(list)).toBe(before);
  });
  it("כותרת שיחה בלי פתיח ובלי לפגוע במילים", () => {
    expect(titleFrom("שלום, אני רוצה קריינות לפתיח")).toBe("קריינות לפתיח"); expect(titleFrom("היום נקליט פודקאסט")).toBe("היום נקליט פודקאסט"); expect(titleFrom("שלום")).toBe("שלום");
  });
});

const RATE = 16000, N = RATE * 2;
const voice = () => Float32Array.from({ length: N }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 200 * i) / RATE) * (i % RATE < RATE * 0.6 ? 1 : 0));
const rms = (d: Float32Array, a = 0, b = d.length) => Math.sqrt(d.subarray(a, b).reduce((s, v) => s + v * v, 0) / (b - a));
const sane = (d: Float32Array) => d.length === N && d.every((v) => Number.isFinite(v) && Math.abs(v) < 2);
describe("עיבודים חדשים באולפן", () => {
  it("לכל אפקט שם ייחודי, ערכים תקינים וסוג מוכר", () => {
    expect(new Set(EFFECTS.map((e: any) => e.value)).size).toBe(EFFECTS.length); expect(new Set(EFFECTS.map((e: any) => e.label)).size).toBe(EFFECTS.length);
    for (const e of EFFECTS) expect(sanitizeNodes(e.nodes), e.value).toHaveLength(e.nodes.length);
  });
  it("STFT בלי שינוי מחזיר את המקור", () => {
    const source = voice(), back = spectral.stft(source, 1024, () => undefined);
    expect(Math.max(...source.map((v, i) => Math.abs(v - back[i])))).toBeLessThan(1e-3);
  });
  it("ניקוי רעש מנמיך את הרעש ושומר על הדיבור", () => {
    const random = dsp.seeded(3), noisy = voice().map((v) => v + (random() * 2 - 1) * 0.02), [clean] = spectral.denoise([noisy], 0.85), a = RATE * 0.7, b = RATE * 0.95;
    expect(sane(clean)).toBe(true); expect(rms(clean, a, b)).toBeLessThan(rms(noisy, a, b) * 0.5); expect(rms(clean, RATE * 0.1, RATE * 0.5)).toBeGreaterThan(rms(noisy, RATE * 0.1, RATE * 0.5) * 0.85);
  });
  it("כל עיבוד שומר על האורך, אינו צורם ומשמיע משהו", () => {
    const v = voice(), all: Array<[string, Float32Array[]]> = [["whisper", spectral.whisper([v])], ["robot", spectral.robotize([v])], ["deess", dsp.deess([v], RATE, 1)], ["level", dsp.level([v], RATE, 1)], ["harmony", dsp.harmony([v], RATE, 7, 0.5)], ["tape", dsp.tapeStop([v], RATE, 1)]];
    for (const [name, [out]] of all) { expect(sane(out), name).toBe(true); expect(rms(out), name).toBeGreaterThan(0.03); }
    for (const run of [() => spectral.denoise([new Float32Array(N)], 1), () => dsp.level([new Float32Array(N)], RATE, 1), () => spectral.whisper([new Float32Array(10)])]) expect(run()[0].every(Number.isFinite)).toBe(true);
  });
  it("יישור עוצמה מקרב חלק חלש לחלק חזק", () => {
    const wave = Float32Array.from({ length: RATE * 6 }, (_, i) => (i < RATE * 3 ? 0.5 : 0.1) * Math.sin(i / 10)), [out] = dsp.level([wave], RATE, 1);
    expect(rms(out, RATE, RATE * 2) / rms(out, RATE * 4, RATE * 5)).toBeLessThan(2);
  });
});

describe("נתוני שימוש", () => {
  const event = { kind: "narration", provider: "gemini", model: "gemini-x", ok: true, ms: 1500, chars: 10, seconds: 5, cost: 0.01, tokensIn: 1, tokensOut: 2 };
  it("רק נתונים מוכרים נשמרים, בלי טקסט חופשי", () => {
    const clean = cleanEvents([{ ...event, text: "סודי" }, { ...event, kind: "x" }, { ...event, model: "<b>" }, { ...event, ok: false, error: "הודעה פרטית" }, null]);
    expect(clean).toHaveLength(2); expect(JSON.stringify(clean)).not.toMatch(/סודי|פרטית/); expect(clean[1].error).toBe("other");
  });
  it("סיכום יומי מפריד צפיות מהפקות ומחשב זמנים", () => {
    const day = addEvents(emptyDay("2026-01-01"), "u", cleanEvents([event, event, { ...event, ok: false, error: "quota" }, { ...event, kind: "page", provider: "device", model: "/agent" }]));
    expect(day.total).toMatchObject({ n: 3, errors: 1 }); expect(day.pages).toEqual({ "/agent": 1 }); expect(day.errors).toEqual({ "narration|gemini|quota": 1 });
    expect(percentile(day.total.ms, 0.5)).toBeGreaterThan(1000); expect(percentile(emptyDay("x").total.ms, 0.5)).toBeNull(); expect(lastDays(3, "2026-03-01")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
  });
});

describe("מערכת טלפונית", () => {
  const server = (replies: Record<string, any> = {}) => { const calls: Array<{ url: string; body: any }> = []; return { calls, fetcher: (async (url: string, init: any) => { calls.push({ url, body: typeof init.body === "string" ? JSON.parse(init.body) : Object.fromEntries(init.body) }); return new Response(JSON.stringify({ responseStatus: "OK", success: true, ...(replies[url.split("/").pop()!.split("?")[0]] ?? {}) })); }) as any }; };
  it("נתיבים מסוכנים נדחים", () => {
    expect(folderPath("ivr2:/1/2/")).toBe("1/2"); expect(folderPath("")).toBe("/");
    for (const bad of ["../x", "1/../2", "1&token=x", "1?x", "a\nb"]) expect(() => folderPath(bad), bad).toThrow();
    expect(() => filePath("1/2")).toThrow(); expect(() => textPath("1/000.wav")).toThrow(); expect(textPath("1/ext.ini")).toBe("1/ext.ini");
  });
  it("הסיסמה והאסימון אף פעם לא בכתובת, והתשובה לדפדפן בלי פרטים אישיים", async () => {
    const { calls, fetcher } = server(); await yemot("Login", { username: "0", password: "p-secret" }, fetcher); await act("t-secret", "status", {}, fetcher);
    expect(calls.map((c) => c.url).join()).not.toContain("secret");
    expect(JSON.stringify(publicSession({ username: "077", password: "p", email: "a@b.c", token: "t" }))).not.toMatch(/a@b|"p"|"t"/);
  });
  it("אין דריסה של קובץ קיים, אין מחיקת תפריט ראשי ואין פעולה לא מוכרת", async () => {
    const { calls, fetcher } = server({ CheckIfFileExists: { fileExists: true } });
    await expect(act("t", "copy", { what: "1/000.wav", target: "2/000.wav" }, fetcher)).rejects.toMatchObject({ code: "input" });
    await expect(act("t", "delete", { what: "/", folder: true }, fetcher)).rejects.toMatchObject({ code: "input" }); await expect(act("t", "RunCampaign", {}, fetcher)).rejects.toMatchObject({ code: "input" });
    expect(calls.some((c) => c.url.endsWith("FileAction"))).toBe(false);
  });
  it("סיסמה שגויה ואימות דו-שלבי מקבלים הודעה מתאימה", async () => {
    const reply = (message: string) => (async () => new Response(JSON.stringify({ responseStatus: "EXCEPTION", message }))) as any;
    await expect(yemot("Login", {}, reply("user name or password is incorrect"))).rejects.toMatchObject({ code: "login" }); await expect(yemot("GetSession", {}, reply("MFA_REQUIRED"))).rejects.toMatchObject({ code: "mfa" });
  });
  it("קובץ גדול נשלח בחלקים ומסתיים בקריאת סיום", async () => {
    const { calls, fetcher } = server({ UploadFile: { path: "ivr2:1/000.wav" } }), id = "0".repeat(8) + "-0000-0000-0000-" + "0".repeat(12), part = (index: string) => readUpload({ id, index, offset: "0", total: "2", size: "10", path: "1", numbered: "1" });
    expect(await upload("t", part("0"), new Uint8Array(5), fetcher)).toEqual({ done: false }); expect(await upload("t", part("1"), new Uint8Array(5), fetcher)).toEqual({ done: true, path: "1/000.wav" });
    expect(calls).toHaveLength(3); expect(calls[2].url).toContain("?done"); expect(() => readUpload({ id: "x" })).toThrow();
  });
});

describe("הנפקת מפתח: המקרים שדווחו", () => {
  it("כל שגיאה מזוהה, עם קישור להפעלת השירות הנכון", () => {
    expect(explain(400, { message: "The project cannot be created because you have exceeded your allotted project quota." }).code).toBe("project_quota");
    const iam = explain(403, { message: "IAM API has not been used in project 555 before or it is disabled." }, "my-project-1");
    expect(iam).toMatchObject({ code: "user_api_disabled", api: "IAM API" }); expect(iam.link).toContain("iam.googleapis.com?project=my-project-1");
  });
  it("כשנגמרה מכסת הפרויקטים מוצעים פרויקטים קיימים, ולא מוצגת הצלחה", async () => {
    const fetcher = (projects: any[]) => (async (url: string) => {
      if (url.includes("projects:search")) return new Response(JSON.stringify({ projects }));
      return new Response(JSON.stringify({ error: { code: 429, message: "The project cannot be created because you have exceeded your allotted project quota." } }), { status: 429 });
    }) as any;
    const result = await advance("t", { step: "project" }, fetcher([{ projectId: "my-old-app", displayName: "ישן", state: "ACTIVE" }]));
    expect(result).toMatchObject({ reason: "quota", choose: [{ id: "my-old-app" }] }); expect(result).not.toHaveProperty("key");
    await expect(advance("t", { step: "project" }, fetcher([]))).rejects.toMatchObject({ code: "project_quota" });
  });
});
