import { beforeEach, describe, expect, it } from "vitest";
import { adoptLocalVoices, cleanVoices, maleVoice, mergeVoices, readVoices, rememberVoice, startingVoice, writeVoices } from "../src/lib/voiceMemory";
import { SHOWS, fallHeight, fallSpeed, nextShow, type Act } from "../src/lib/mascot";
import { voiceCatalog } from "../src/lib/catalogs";

const saved = new Map<string, string>();
beforeEach(() => {
  saved.clear();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) } });
});

describe("הקול האחרון", () => {
  it("בלי קול שמור נבחר קול גברי בכל ספק", () => {
    expect(voiceCatalog.find((v) => v.id === startingVoice(readVoices("u1")))?.gender).toBe("male");
    expect(startingVoice({}, "elevenlabs")).toMatch(/^el:/);
  });
  it("נשמר לכל ספק ולכל חשבון בנפרד", () => {
    rememberVoice("u1", "Kore", 10); rememberVoice("u1", "el:abc", 20);
    expect(startingVoice(readVoices("u1"))).toBe("el:abc");
    expect(startingVoice(readVoices("u1"), "gemini")).toBe("Kore");
    expect(startingVoice(readVoices("u2"))).toBe("Charon");
    rememberVoice("u1", "Puck", 30);
    expect(readVoices("u1")).toEqual({ gemini: { id: "Puck", at: 30 }, elevenlabs: { id: "el:abc", at: 20 } });
  });
  it("בחירה מהגרסה הקודמת עוברת לחשבון ולא נשארת למשתמש הבא", () => {
    saved.set("voicemaster_voice", "Fenrir"); saved.set("voicemaster_voice_elevenlabs", "el:old");
    const mine = adoptLocalVoices("u1");
    expect([startingVoice(mine), startingVoice(mine, "elevenlabs")]).toEqual(["Fenrir", "el:old"]);
    expect(startingVoice(adoptLocalVoices("u2"))).toBe("Charon");
  });
  it("קול חדש יותר ממכשיר אחר גובר, ונתון פגום נדחה", () => {
    expect(mergeVoices({ gemini: { id: "Puck", at: 5 } }, { gemini: { id: "Kore", at: 9 } }).gemini?.id).toBe("Kore");
    expect(cleanVoices({ gemini: { id: "el:x", at: 1 }, elevenlabs: { id: 5, at: 1 } })).toEqual({});
    writeVoices("u3", {}); saved.set("voicemaster_used_voices_u3", "{שבור"); expect(readVoices("u3")).toEqual({});
  });
  it("קול שני לפודקאסט הוא קול גברי אחר", () => {
    const list = [{ id: "a", name: "", description: "", gender: "female" as const }, { id: "b", name: "", description: "", gender: "male" as const }, { id: "c", name: "", description: "", gender: "neutral" as const }];
    expect(maleVoice(list)?.id).toBe("b"); expect(maleVoice(list, "b")?.id).toBe("c");
  });
});

describe("דמות המיקרופון", () => {
  it("לא חוזרת על הפתעות אחרונות", () => {
    const recent: Act[] = ["sing", "look", "hum"];
    for (let r = 0; r < 1; r += 0.01) expect(recent).not.toContain(nextShow(recent, r));
    expect(new Set(Array.from({ length: 400 }, (_, i) => nextShow([], i / 400))).size).toBe(SHOWS.length);
  });
  it("יורדת לאט, מאטה בסוף ונוחתת במקום המקורי", () => {
    for (const height of [40, 200, 700]) {
      let left = height, t = 0, last = 0;
      while (left > 0.4 && t < 20) { t += 1 / 60; last = fallSpeed(left, height, t); left -= last / 60; }
      expect(t).toBeGreaterThan(0.8); expect(t).toBeLessThan(7); expect(last).toBeLessThan(20);
    }
    expect(fallHeight(0, 3)).toEqual({ x: 0, sway: expect.closeTo(0) }); expect(fallHeight(1, 0).x).toBe(1);
  });
});
