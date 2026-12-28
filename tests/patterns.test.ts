import { describe, expect, it } from "vitest";
import { insertTime, makeProject, upgradeProject } from "../src/lib/studio/edits";
import { BEATS, beatPattern, cleanNotes, makeChannel, makePattern, mapPattern, setTempo, toggleStep } from "../src/lib/studio/patterns";
import { PRESETS } from "../src/lib/studio/instruments";
import { clipEnd, PATTERN_PREFIX, patternSeconds, type Clip } from "../src/lib/studio/types";
import { createZip, readZip } from "../src/lib/zip";
import { GUIDE_TARGETS, STUDIO_TOUR, targetInfo } from "../src/lib/guide";

const clip = (patch: Partial<Clip>): Clip => ({ id: "c", trackId: "", sourceId: "s", name: "", kind: "narration", start: 0, offset: 0, length: 2, speed: 1, keepPitch: true, pitch: 0, gain: 1, fadeIn: 0, fadeOut: 0, muted: false, effects: [], ...patch });

describe("תבניות", () => {
  it("כל מקצב מוכן משתמש בכלים קיימים ובצעדים שבתוך התיבה", () => {
    for (const beat of BEATS) for (const channel of beatPattern(beat.id).channels) {
      expect(PRESETS.some((p) => p.id === channel.preset)).toBe(true);
      for (const note of channel.notes) expect(note.step).toBeLessThan(16);
    }
  });
  it("צעד נדלק ונכבה", () => {
    const on = toggleStep(makeChannel("kick"), 4);
    expect(on.notes.map((n) => n.step)).toEqual([4]);
    expect(toggleStep(on, 4).notes).toEqual([]);
  });
  it("תווים לא תקינים אינם נכנסים לתבנית", () => {
    for (const note of cleanNotes([{ step: "x" }, { step: 99, key: 500 }, { step: 2, key: 60, velocity: 9 }], 16, 60)) {
      expect(Number.isFinite(note.step) && note.step >= 0 && note.step < 16).toBe(true);
      expect(note.key).toBeLessThanOrEqual(127); expect(note.velocity).toBeLessThanOrEqual(1);
    }
  });
  it("שינוי קצב מתאים את התבניות ולא נוגע בהקלטות", () => {
    const base = makeProject("local"), pattern = makePattern("a"), length = patternSeconds(pattern, base);
    const project = { ...base, patterns: [pattern], clips: [clip({ id: "p", sourceId: PATTERN_PREFIX + pattern.id, kind: "pattern", length, trackId: base.tracks[1].id }), clip({ id: "v", trackId: base.tracks[0].id })] };
    const fast = setTempo(project, base.bpm * 2);
    expect(clipEnd(fast.clips.find((c) => c.id === "p")!)).toBeCloseTo(length / 2);
    expect(clipEnd(fast.clips.find((c) => c.id === "v")!)).toBe(2);
    expect(mapPattern(project, pattern.id, (p) => ({ ...p, name: "b" })).patterns[0].name).toBe("b");
  });
});
describe("פרויקט", () => {
  it("פרויקט ישן נפתח עם כל השדות החדשים והקליפים שלו", () => {
    const { bpm, beats, markers, patterns, ...rest } = makeProject("local");
    const old = { ...rest, clips: [clip({})], master: { volume: 1, limiter: true }, tracks: rest.tracks.map(({ effects, automation, lowCut, ...t }) => t) } as any, next = upgradeProject(old);
    expect(next.bpm).toBeGreaterThan(0); expect(next.patterns).toEqual([]); expect(next.master.effects).toEqual([]);
    expect(next.tracks.every((t) => Array.isArray(t.effects) && Array.isArray(t.automation) && t.lowCut === 0)).toBe(true);
    expect(next.clips).toHaveLength(1);
  });
  it("הוספת זמן מזיזה את מה שאחריו", () => {
    const base = makeProject("local"), next = insertTime({ ...base, clips: [clip({ id: "a", length: 1 }), clip({ id: "b", start: 3 })] }, 2, 5);
    expect(next.clips.map((c) => c.start)).toEqual([0, 8]);
  });
  it("ZIP נקרא בדיוק כפי שנכתב, כולל שמות בעברית", async () => {
    const files = await readZip(await createZip([{ name: "קריינות 1.txt", data: "שלום" }, { name: "b.bin", data: new Blob([new Uint8Array([0, 255, 7])]) }]));
    expect(await files.get("קריינות 1.txt")!.text()).toBe("שלום");
    expect([...new Uint8Array(await files.get("b.bin")!.arrayBuffer())]).toEqual([0, 255, 7]);
  });
});
it("כל יעד בסיור האולפן מוכר, ואין מזהים כפולים", () => {
  expect(STUDIO_TOUR.filter((s) => !targetInfo(s.target))).toEqual([]);
  expect(new Set(GUIDE_TARGETS.map((t) => t.id)).size).toBe(GUIDE_TARGETS.length);
});
