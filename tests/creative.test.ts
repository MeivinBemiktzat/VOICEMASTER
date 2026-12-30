import { describe, expect, it, vi, beforeEach } from "vitest";
import { spokenWords, unitWords, wordAt, wordTimes, captionsToSrt } from "../src/lib/audio/captions";
import { castVoices, cleanStory, emptyStory, planStory, storyScript, type Story } from "../src/lib/story";
import { readInfo, writeCover } from "../src/lib/cover";
import { buildMix, MIX_DEFAULTS } from "../src/lib/mix";
import { duckPoints, speechRegions } from "../src/lib/studio/engine";
import { safeHref } from "../src/components/Markdown";
import type { Source } from "../src/lib/studio/types";
import type { VoiceOption } from "../src/lib/types";

const voices = [["m1", "male"], ["m2", "male"], ["f1", "female"]].map(([id, gender]) => ({ id, name: id, gender, description: "" }) as unknown as VoiceOption);
const story = (): Story => { const s = emptyStory("m1", "המפתח"), boy = { id: "b", name: "יוסי", role: "", style: "נרגש", gender: "male" as const, voice: "m2" }; return { ...s, characters: [...s.characters, boy], lines: [{ id: "1", kind: "speech", who: s.characters[0].id, text: "היה היה: ילד אחד, [לוחש] סקרן מאוד." }, { id: "2", kind: "sound", sound: "x", name: "פתיחת דלת (עץ)", under: true, volume: 0.5 }, { id: "3", kind: "pause", seconds: 1 }, { id: "4", kind: "speech", who: "b", text: "מצאתי\nמפתח!" }] }; };

describe("כתוביות", () => {
  it("הנחיות ושמות דוברים אינם מילים", () => {
    const text = "יוסי: שלום [צוחק] לכם. (כן)"; expect(spokenWords(text, true).map((w) => text.slice(w.start, w.end))).toEqual(["שלום", "לכם.", "(כן)"]);
  });
  it("הזמנים עולים, מתחילים בדיבור ומתיישרים להפסקה", () => {
    const rate = 8000, samples = new Float32Array(rate * 4), tone = (a: number, b: number) => { for (let i = a * rate; i < b * rate; i++) samples[i] = Math.sin(i / 5) * 0.5; };
    tone(0.5, 1.5); tone(2.5, 3.5);
    const words = ["אחת", "שתיים.", "שלוש", "ארבע."], t = wordTimes({ samples, sampleRate: rate }, words);
    expect(t).toHaveLength(4); expect(t[0]).toBeCloseTo(0.5, 1); expect(t[2]).toBeCloseTo(2.5, 1); expect([...t].sort((a, b) => a - b)).toEqual(t); expect(wordAt(t, 2.6, 4)).toBe(2);
  });
  it("קובץ SRT תקין", () => { const text = "שלום לכם. מה שלומכם?"; const srt = captionsToSrt(text, [0, 0.5, 1.2, 1.6], 3); expect(srt).toMatch(/^1\n00:00:00,000 --> /); expect(srt).toContain("שלומכם?"); });
});
describe("סיפורים", () => {
  it("בתסריט יש אותן מילים מוקראות כמו בשורות, ולכן הכתוביות מסונכרנות", () => {
    const s = story(), script = storyScript(s), each = s.lines.flatMap((l) => (l.kind === "speech" ? spokenWords(l.text).flatMap((w) => unitWords(l.text.slice(w.start, w.end))) : []));
    expect(spokenWords(script, true).map((w) => script.slice(w.start, w.end))).toEqual(each);
  });
  it("לכל דמות קול אחר לפי המין, ובחירה קיימת נשמרת", () => {
    const c = (name: string, gender: "male" | "female", voice = "") => ({ id: name, name, role: "", style: "", gender, voice });
    expect(castVoices([c("המספר", "male"), c("א", "male"), c("ב", "female"), c("ג", "male", "m2")], voices, "m1").map((x) => x.voice)).toEqual(["m1", "m1", "f1", "m2"]);
  });
  it("נתון פגום מתוקן או נדחה", () => { expect(cleanStory({ id: 1 })).toBeNull(); const s = cleanStory({ ...story(), gap: "x", lines: [{ kind: "speech", who: "nobody", text: "a" }, { kind: "pause", seconds: 99 }] })!; expect(s.lines).toHaveLength(1); expect(s.lines[0]).toMatchObject({ seconds: 10 }); expect(s.gap).toBe(0.45); });
  it("התחזית כוללת את כל השורות", () => { expect(planStory(story()).requests).toBe(2); expect(planStory(story()).seconds).toBeGreaterThan(2); });
});
describe("עטיפה ל-MP3", () => {
  const frame = new Uint8Array(417); frame.set([0xff, 0xfb, 0x90, 0x00]);
  it("כותב כותרת, מבצע ותמונה בעברית, והשמע לא משתנה", async () => {
    const cover = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), out = new Uint8Array(await (await writeCover(frame.slice().buffer, cover.buffer, { title: "שיעור בפרשה", artist: "הרב כהן" })).arrayBuffer());
    expect(readInfo(out)).toEqual({ title: "שיעור בפרשה", artist: "הרב כהן" }); expect(new TextDecoder("latin1").decode(out)).toContain("APIC"); expect([...out.slice(-417)]).toEqual([...frame]);
    const again = new Uint8Array(await (await writeCover(out.buffer, null, { title: "אחר" })).arrayBuffer()); expect(readInfo(again)).toEqual({ title: "אחר" });
  });
  it("קובץ בלי תג אינו מפיל", () => { expect(readInfo(frame)).toEqual({}); expect(readInfo(new Uint8Array(0))).toEqual({}); });
});
describe("הנמכה אוטומטית", () => {
  const src = (id: string, duration: number, on: Array<[number, number]>, level = 0.5): Source => { const peaks = new Float32Array(duration * 100); for (const [a, b] of on) peaks.fill(level, a * 100, b * 100); return { id, name: id, kind: "narration", blob: new Blob(), duration, peaks, createdAt: 0 }; };
  it("ברירת המחדל זהה להתנהגות הקודמת, והפרמטרים משנים אותה", () => {
    expect(duckPoints([[5, 8]], 20).map(([t]) => +t.toFixed(2))).toEqual(expect.arrayContaining([4.72, 5, 8.1, 8.75]));
    expect(duckPoints([[5, 8]], 20, { attack: 1, release: 2, hold: 0.5 }).map(([t]) => +t.toFixed(2))).toEqual(expect.arrayContaining([4, 5, 8.5, 10.5]));
  });
  it("רגישות גבוהה מזהה גם דיבור חלש", () => {
    const v = src("v", 10, [[1, 2]]); v.peaks.fill(0.015, 500, 700);
    const m = src("m", 4, [[0, 4]]), { project, sources } = buildMix(v, m, { ...MIX_DEFAULTS, intro: 0 });
    expect(speechRegions(project, sources, 0.5)).toHaveLength(1); expect(speechRegions(project, sources, 1)).toHaveLength(2);
  });
  it("המוזיקה חוזרת עד סוף הדיבור, בלי חורים", () => {
    const { project } = buildMix(src("v", 20, []), src("m", 6, []), MIX_DEFAULTS), music = project.clips.slice(1), end = 20 + MIX_DEFAULTS.intro + MIX_DEFAULTS.outro;
    for (let i = 1; i < music.length; i++) expect(music[i].start).toBeLessThan(music[i - 1].start + music[i - 1].length);
    expect(music.at(-1)!.start + music.at(-1)!.length).toBeCloseTo(end, 1);
    expect(buildMix(src("v", 20, []), src("m", 6, []), { ...MIX_DEFAULTS, loop: false }).project.clips).toHaveLength(2);
  });
});
describe("קישורים בתשובות הסוכן", () => {
  it("כתובות מסוכנות נחסמות", () => { for (const bad of ["javascript:alert(1)", " JaVaScript:alert(1)", "data:text/html,x", "vbscript:x", "java\nscript:alert(1)"]) expect(safeHref(bad)).toBeFalsy(); expect(safeHref("https://example.org/a")).toBeTruthy(); expect(safeHref("/narration")).toBeTruthy(); });
});
