import { describe, expect, it } from "vitest";
import { activeRegions, computePeaks, loudnessGain, noiseGate, pitchShift, reverse, timeStretch } from "../src/lib/studio/dsp";
import * as edits from "../src/lib/studio/edits";
import { clipDuration, clipEnd, projectEnd, type Clip } from "../src/lib/studio/types";
import { duckPoints, valueAt } from "../src/lib/studio/engine";
import { EFFECTS, sanitizeNodes } from "../src/lib/studio/effects";

const RATE = 16000;
const tone = (seconds: number, freq = 220, amp = 0.5) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / RATE));
const frequency = (data: Float32Array) => {
  let n = 0; const a = Math.floor(data.length * 0.2), b = Math.floor(data.length * 0.8);
  for (let i = a + 1; i < b; i++) if (data[i - 1] < 0 && data[i] >= 0) n++;
  return (n * RATE) / (b - a);
};
const clip = (patch: Partial<Clip> = {}): Clip => ({ id: "a", trackId: "t", sourceId: "s", name: "קליפ", kind: "narration", start: 0, offset: 0, length: 10, speed: 1, keepPitch: true, pitch: 0, gain: 1, fadeIn: 0, fadeOut: 0, muted: false, effects: [], ...patch });
const project = (...clips: Clip[]) => ({ ...edits.makeProject("local"), clips });

describe("עיבוד אות", () => {
  it("מתיחת זמן משנה אורך ושומרת גובה ועוצמה", () => {
    for (const factor of [0.6, 1.5, 2]) {
      const [out] = timeStretch([tone(3)], RATE, factor);
      expect(out.length / RATE).toBeCloseTo(3 * factor, 1);
      expect(Math.abs(frequency(out) - 220)).toBeLessThan(4);
      const mid = out.subarray(RATE, RATE + 1600);
      expect(Math.max(...mid)).toBeGreaterThan(0.42); expect(Math.max(...mid)).toBeLessThan(0.58);
    }
  });
  it("שינוי גובה שומר על האורך", () => {
    const [out] = pitchShift([tone(3)], RATE, 12);
    expect(out.length / RATE).toBeCloseTo(3, 1);
    expect(Math.abs(frequency(out) - 440)).toBeLessThan(8);
  });
  it("היפוך פעמיים מחזיר את המקור", () => { const t = tone(0.1); expect(reverse(reverse([t]))[0]).toEqual(t); });
  it("שער רעש מסיר רעש ושומר דיבור", () => {
    const data = new Float32Array(RATE * 2); data.set(tone(1, 220, 0.5)); for (let i = RATE; i < data.length; i++) data[i] = 0.002 * Math.sin(i);
    const [out] = noiseGate([data], RATE, -38);
    expect(Math.max(...out.subarray(RATE * 1.8))).toBeLessThan(0.0005); expect(Math.max(...out.subarray(0, RATE))).toBeGreaterThan(0.45);
  });
  it("איזון עוצמה אינו חוצה את תקרת הפסגה", () => {
    expect(loudnessGain([tone(1, 220, 0.05)], RATE) * 0.05).toBeLessThan(0.9);
    const spiky = tone(1, 220, 0.05); spiky[100] = 0.8;
    expect(loudnessGain([spiky], RATE) * 0.8).toBeLessThanOrEqual(0.892);
  });
  it("זיהוי קטעי דיבור", () => {
    const data = new Float32Array(RATE * 5); data.set(tone(1), 0); data.set(tone(1), RATE * 3);
    const regions = activeRegions(computePeaks([data], RATE, 100), 100, { minGap: 0.5, pad: 0.1 });
    expect(regions).toHaveLength(2); expect(regions[1][0]).toBeCloseTo(2.9, 1); expect(regions[1][1]).toBeCloseTo(4.1, 1);
  });
  it("הנמכת מוזיקה יורדת בדיבור וחוזרת אחריו", () => {
    const points = duckPoints([[2, 4], [8, 9]], 12);
    expect(valueAt(points, 0)).toBe(1); expect(valueAt(points, 3)).toBeCloseTo(0.25, 1); expect(valueAt(points, 6)).toBe(1);
    for (let i = 1; i < points.length; i++) expect(points[i][0]).toBeGreaterThanOrEqual(points[i - 1][0]);
  });
});

describe("עריכה", () => {
  it("פיצול שומר על רצף האודיו גם במהירות שונה", () => {
    const result = edits.splitClip(clip({ start: 2, speed: 2, offset: 1 }), 4)!;
    expect(result[0].length).toBe(4); expect(result[1]).toMatchObject({ start: 4, offset: 5, length: 6 });
    expect(clipEnd(result[1])).toBe(clipEnd(clip({ start: 2, speed: 2 })));
    expect(edits.splitClip(clip(), 0)).toBeNull();
  });
  it("קיצוץ מוגבל לגבולות המקור", () => {
    const c = clip({ start: 5, offset: 2, length: 4 });
    expect(edits.trimClip(c, "start", 0, 10)).toMatchObject({ start: 3, offset: 0, length: 6 });
    expect(edits.trimClip(c, "end", 100, 10).length).toBe(8);
  });
  it("מחיקת טווח עם צמצום וללא צמצום", () => {
    const p = project(clip(), clip({ id: "b", start: 12, length: 3 }));
    const ripple = edits.deleteRange(p, 2, 5, null, true);
    expect(ripple.clips.map((c) => [c.start, c.length])).toEqual([[0, 2], [2, 5], [9, 3]]);
    expect(new Set(ripple.clips.map((c) => c.id)).size).toBe(3);
    expect(projectEnd(edits.deleteRange(p, 2, 5, null, false))).toBe(15);
    expect(edits.deleteRange(p, 11, 20, null, false).clips).toHaveLength(1);
  });
  it("השארת טווח בלבד", () => {
    const p = edits.keepRange(project(clip(), clip({ id: "b", start: 12, length: 3 })), 4, 13);
    expect(p.clips.map((c) => [c.start, c.offset, c.length])).toEqual([[0, 4, 6], [8, 0, 1]]);
  });
  it("מוזיקה מתארכת בלולאה לאורך היעד", () => {
    const p = edits.fitClip(project(clip({ kind: "music" })), "a", 34, 10);
    expect(p.clips.length).toBeGreaterThan(3); expect(projectEnd(p)).toBeCloseTo(34, 1);
    expect(p.clips[p.clips.length - 1].fadeOut).toBeGreaterThan(1);
    const short = edits.fitClip(project(clip()), "a", 6, 10); expect(clipDuration(short.clips[0])).toBe(6);
  });
  it("הסרת שקטים מצמידה את ההמשך", () => {
    const p = edits.replaceWithRegions(project(clip(), clip({ id: "b", start: 10 })), "a", [[0, 3], [5, 8]]);
    expect(p.clips.map((c) => c.start)).toEqual([0, 3, 6]);
  });
  it("מעבר הדרגתי יוצר חפיפה", () => {
    const p = edits.crossfade(project(clip(), clip({ id: "b", start: 10 })), ["a", "b"], 1);
    expect(p.clips[1].start).toBe(9); expect(p.clips[0].fadeOut).toBe(1); expect(p.clips[1].fadeIn).toBe(1);
  });
});

describe("אפקטים", () => {
  it("כל האפקטים מהעורך הקודם קיימים", () => {
    const names = "echo reverb chorus flanger phaser distortion telephone lowpass highpass robot pitch compressor stereo reverse vinyl radio stutter glitch vibrato tremolo megaphone underwater bassboost sparkle slapback pingpong gate limiter bitcrush detune warmth telephone2".split(" ");
    for (const name of names) expect(EFFECTS.find((e) => e.value === name)?.nodes.length, name).toBeGreaterThan(0);
  });
  it("הגדרת אפקט מהסוכן עוברת סינון", () => {
    expect(sanitizeNodes([{ type: "eval", code: "x" }, { type: "delay", time: 99, feedback: 5, mix: "abc" }, { type: "lowpass", freq: 900, onload: "x" }]))
      .toEqual([{ type: "delay", time: 1.5, feedback: 0.85, mix: 0.35 }, { type: "lowpass", freq: 900 }]);
  });
});
