import type { CustomEffect, ClipEffectRef } from "./types";
import { bitcrush, crackle, deess, glitch, harmony, level, noiseGate, pitchShift, reverse, seeded, stutter, tapeStop, type Channels } from "./dsp";
import { denoise, robotize, whisper } from "./spectral";

/**
 * כל אפקט הוא רצף של אבני בניין. כך האפקטים המובנים, האפקטים שהסוכן בונה
 * וההשמעה והייצוא עוברים כולם באותו קוד בדיוק.
 */
export type Primitive =
  | { type: "lowpass" | "highpass" | "bandpass" | "notch"; freq: number; q?: number }
  | { type: "lowshelf" | "highshelf"; freq: number; gain: number }
  | { type: "peaking"; freq: number; gain: number; q?: number }
  | { type: "delay"; time: number; feedback: number; mix: number }
  | { type: "pingpong"; time: number; feedback: number; mix: number }
  | { type: "reverb"; seconds: number; mix: number }
  | { type: "distortion"; amount: number }
  | { type: "compressor"; threshold: number; ratio: number }
  | { type: "chorus"; time: number; depth: number; rate: number; mix: number; feedback?: number }
  | { type: "phaser"; rate: number; depth: number; mix: number }
  | { type: "tremolo"; rate: number; depth: number }
  | { type: "vibrato"; rate: number; depth: number }
  | { type: "widen"; time: number }
  | { type: "pan"; value: number }
  | { type: "gain"; db: number }
  | { type: "pitch"; semitones: number }
  | { type: "bitcrush"; bits: number; hold: number }
  | { type: "gate"; threshold: number }
  | { type: "stutter"; slice: number; repeats: number }
  | { type: "glitch"; density: number }
  | { type: "crackle"; level: number }
  | { type: "autopan"; rate: number; depth: number }
  | { type: "ring"; freq: number; mix: number }
  | { type: "wah"; freq: number; depth: number; rate: number; q?: number }
  | { type: "exciter"; freq: number; amount: number; mix: number }
  | { type: "harmony"; semitones: number; mix: number }
  | { type: "denoise" | "deess" | "level"; amount: number }
  | { type: "tapestop"; seconds: number }
  | { type: "reverse" | "whisper" | "robotize" };

export interface EffectDef { value: string; label: string; group: string; nodes: Primitive[] }

export const EFFECTS: EffectDef[] = [
  { value: "studio_voice", label: "קריינות אולפן", group: "ערכות מוכנות", nodes: [{ type: "highpass", freq: 75 }, { type: "level", amount: 0.7 }, { type: "deess", amount: 0.6 }, { type: "lowshelf", freq: 180, gain: 2 }, { type: "peaking", freq: 320, gain: -3, q: 1 }, { type: "peaking", freq: 4000, gain: 3, q: 0.8 }, { type: "compressor", threshold: -22, ratio: 3 }] },
  { value: "broadcast", label: "קול שדרן", group: "ערכות מוכנות", nodes: [{ type: "highpass", freq: 60 }, { type: "deess", amount: 0.7 }, { type: "lowshelf", freq: 160, gain: 5 }, { type: "peaking", freq: 400, gain: -3, q: 1.2 }, { type: "peaking", freq: 3200, gain: 4, q: 0.8 }, { type: "exciter", freq: 5000, amount: 0.3, mix: 0.18 }, { type: "compressor", threshold: -30, ratio: 6 }, { type: "gain", db: 3 }] },
  { value: "home_fix", label: "הצלת הקלטה ביתית", group: "ערכות מוכנות", nodes: [{ type: "denoise", amount: 0.8 }, { type: "highpass", freq: 95 }, { type: "level", amount: 0.8 }, { type: "peaking", freq: 450, gain: -4, q: 1.1 }, { type: "peaking", freq: 3800, gain: 3, q: 0.9 }, { type: "deess", amount: 0.6 }, { type: "compressor", threshold: -24, ratio: 3 }] },
  { value: "ivr_ready", label: "מוכן לקו טלפוני", group: "ערכות מוכנות", nodes: [{ type: "level", amount: 0.8 }, { type: "highpass", freq: 180 }, { type: "lowpass", freq: 3700 }, { type: "peaking", freq: 2200, gain: 4, q: 0.8 }, { type: "compressor", threshold: -26, ratio: 5 }, { type: "gain", db: 3 }] },
  { value: "podcast_voice", label: "קול פודקאסט", group: "ערכות מוכנות", nodes: [{ type: "highpass", freq: 80 }, { type: "level", amount: 0.6 }, { type: "lowshelf", freq: 200, gain: 3 }, { type: "deess", amount: 0.5 }, { type: "highshelf", freq: 9000, gain: 2 }, { type: "compressor", threshold: -24, ratio: 3.5 }] },
  { value: "story", label: "סיפור עם אווירה", group: "ערכות מוכנות", nodes: [{ type: "lowshelf", freq: 200, gain: 4 }, { type: "highshelf", freq: 7000, gain: -2 }, { type: "compressor", threshold: -24, ratio: 3 }, { type: "reverb", seconds: 1.6, mix: 0.16 }] },

  { value: "enhance", label: "שיפור דיבור", group: "שיפור קול", nodes: [{ type: "highpass", freq: 80 }, { type: "peaking", freq: 300, gain: -2.5, q: 1 }, { type: "peaking", freq: 3500, gain: 3.5, q: 0.9 }, { type: "compressor", threshold: -24, ratio: 3 }] },
  { value: "compressor", label: "דחיסה / Compressor", group: "שיפור קול", nodes: [{ type: "compressor", threshold: -26, ratio: 5 }] },
  { value: "limiter", label: "מגביל עוצמה", group: "שיפור קול", nodes: [{ type: "compressor", threshold: -8, ratio: 20 }] },
  { value: "gate", label: "שער רעש", group: "שיפור קול", nodes: [{ type: "gate", threshold: -38 }] },
  { value: "warmth", label: "חום אנלוגי", group: "שיפור קול", nodes: [{ type: "lowshelf", freq: 220, gain: 4 }, { type: "highshelf", freq: 8000, gain: -2 }, { type: "distortion", amount: 0.06 }] },
  { value: "bassboost", label: "חיזוק בס", group: "שיפור קול", nodes: [{ type: "lowshelf", freq: 140, gain: 9 }] },
  { value: "sparkle", label: "צליל נוצץ", group: "שיפור קול", nodes: [{ type: "highshelf", freq: 6000, gain: 7 }, { type: "reverb", seconds: 0.8, mix: 0.12 }] },
  { value: "stereo", label: "הרחבת סטריאו", group: "שיפור קול", nodes: [{ type: "widen", time: 0.014 }] },
  { value: "denoise", label: "ניקוי רעש רקע", group: "שיפור קול", nodes: [{ type: "denoise", amount: 0.85 }] },
  { value: "leveler", label: "יישור עוצמת הדיבור", group: "שיפור קול", nodes: [{ type: "level", amount: 0.85 }] },
  { value: "deesser", label: "ריכוך שריקות ס ו-ש", group: "שיפור קול", nodes: [{ type: "deess", amount: 0.85 }] },
  { value: "dehum", label: "הסרת זמזום חשמל", group: "שיפור קול", nodes: [{ type: "notch", freq: 50, q: 12 }, { type: "notch", freq: 100, q: 14 }, { type: "notch", freq: 150, q: 16 }, { type: "notch", freq: 200, q: 18 }, { type: "highpass", freq: 45 }] },
  { value: "clarity", label: "בהירות ומובנות", group: "שיפור קול", nodes: [{ type: "peaking", freq: 280, gain: -3, q: 1 }, { type: "peaking", freq: 2800, gain: 4, q: 0.8 }, { type: "exciter", freq: 4500, amount: 0.25, mix: 0.15 }] },
  { value: "air", label: "אוויר וברק", group: "שיפור קול", nodes: [{ type: "highshelf", freq: 10000, gain: 5 }, { type: "exciter", freq: 7000, amount: 0.2, mix: 0.12 }] },
  { value: "demud", label: "הסרת עמימות", group: "שיפור קול", nodes: [{ type: "peaking", freq: 260, gain: -5, q: 1.1 }, { type: "peaking", freq: 550, gain: -2.5, q: 1.4 }] },
  { value: "soften", label: "ריכוך קול חד", group: "שיפור קול", nodes: [{ type: "peaking", freq: 3000, gain: -4, q: 1 }, { type: "highshelf", freq: 7000, gain: -3 }] },
  { value: "body", label: "עומק ונוכחות", group: "שיפור קול", nodes: [{ type: "lowshelf", freq: 170, gain: 5 }, { type: "peaking", freq: 120, gain: 2, q: 1 }, { type: "compressor", threshold: -22, ratio: 3 }] },

  { value: "echo", label: "הד / Echo", group: "מרחב", nodes: [{ type: "delay", time: 0.28, feedback: 0.35, mix: 0.35 }] },
  { value: "reverb", label: "הדהוד / Reverb", group: "מרחב", nodes: [{ type: "reverb", seconds: 2.2, mix: 0.4 }] },
  { value: "slapback", label: "הד קצר", group: "מרחב", nodes: [{ type: "delay", time: 0.11, feedback: 0, mix: 0.5 }] },
  { value: "pingpong", label: "הד מתחלף בסטריאו", group: "מרחב", nodes: [{ type: "pingpong", time: 0.32, feedback: 0.42, mix: 0.42 }] },
  { value: "room", label: "חדר קטן", group: "מרחב", nodes: [{ type: "reverb", seconds: 0.5, mix: 0.3 }] },
  { value: "hall", label: "אולם", group: "מרחב", nodes: [{ type: "delay", time: 0.03, feedback: 0, mix: 0.12 }, { type: "reverb", seconds: 3.2, mix: 0.42 }] },
  { value: "grandhall", label: "היכל אבן גדול", group: "מרחב", nodes: [{ type: "delay", time: 0.06, feedback: 0.1, mix: 0.18 }, { type: "reverb", seconds: 5.5, mix: 0.55 }, { type: "highshelf", freq: 6000, gain: -3 }] },
  { value: "cave", label: "מערה", group: "מרחב", nodes: [{ type: "delay", time: 0.19, feedback: 0.45, mix: 0.3 }, { type: "reverb", seconds: 4, mix: 0.5 }, { type: "lowpass", freq: 4200 }] },
  { value: "tiles", label: "חדר מרוצף", group: "מרחב", nodes: [{ type: "reverb", seconds: 0.9, mix: 0.45 }, { type: "peaking", freq: 2600, gain: 4, q: 1.2 }] },
  { value: "stadium", label: "מערכת כריזה ברחבה", group: "מרחב", nodes: [{ type: "highpass", freq: 260 }, { type: "lowpass", freq: 5200 }, { type: "delay", time: 0.24, feedback: 0.3, mix: 0.32 }, { type: "delay", time: 0.41, feedback: 0.2, mix: 0.2 }, { type: "reverb", seconds: 2.6, mix: 0.3 }] },
  { value: "canyon", label: "הד בין הרים", group: "מרחב", nodes: [{ type: "delay", time: 0.7, feedback: 0.45, mix: 0.4 }, { type: "lowpass", freq: 6000 }] },
  { value: "dub", label: "הד מתמשך", group: "מרחב", nodes: [{ type: "delay", time: 0.375, feedback: 0.68, mix: 0.38 }] },
  { value: "doubler", label: "הכפלת קול", group: "מרחב", nodes: [{ type: "delay", time: 0.028, feedback: 0, mix: 0.55 }, { type: "widen", time: 0.012 }] },

  { value: "chorus", label: "מקהלה / Chorus", group: "תנועה", nodes: [{ type: "chorus", time: 0.025, depth: 0.004, rate: 1.2, mix: 0.5 }] },
  { value: "flanger", label: "Flanger", group: "תנועה", nodes: [{ type: "chorus", time: 0.004, depth: 0.0025, rate: 0.3, mix: 0.6, feedback: 0.5 }] },
  { value: "phaser", label: "Phaser", group: "תנועה", nodes: [{ type: "phaser", rate: 0.5, depth: 700, mix: 0.6 }] },
  { value: "vibrato", label: "ויברטו", group: "תנועה", nodes: [{ type: "vibrato", rate: 5, depth: 0.0016 }] },
  { value: "tremolo", label: "טרמולו", group: "תנועה", nodes: [{ type: "tremolo", rate: 7, depth: 0.65 }] },
  { value: "autopan", label: "מעבר בין הצדדים", group: "תנועה", nodes: [{ type: "autopan", rate: 0.35, depth: 0.85 }] },
  { value: "rotary", label: "רמקול מסתובב", group: "תנועה", nodes: [{ type: "chorus", time: 0.006, depth: 0.0016, rate: 5.6, mix: 0.6 }, { type: "tremolo", rate: 5.6, depth: 0.35 }, { type: "autopan", rate: 5.6, depth: 0.5 }] },
  { value: "wah", label: "וואה", group: "תנועה", nodes: [{ type: "wah", freq: 900, depth: 650, rate: 1.6, q: 4 }] },
  { value: "seasick", label: "גלים", group: "תנועה", nodes: [{ type: "vibrato", rate: 0.45, depth: 0.006 }, { type: "tremolo", rate: 0.45, depth: 0.3 }] },
  { value: "dream", label: "חלום", group: "תנועה", nodes: [{ type: "chorus", time: 0.03, depth: 0.006, rate: 0.6, mix: 0.6 }, { type: "pingpong", time: 0.42, feedback: 0.45, mix: 0.3 }, { type: "reverb", seconds: 3, mix: 0.4 }, { type: "highshelf", freq: 5000, gain: 2 }] },

  { value: "telephone", label: "טלפון", group: "אופי", nodes: [{ type: "highpass", freq: 450 }, { type: "lowpass", freq: 3200 }, { type: "peaking", freq: 1800, gain: 4 }] },
  { value: "telephone2", label: "טלפון ישן", group: "אופי", nodes: [{ type: "highpass", freq: 550 }, { type: "lowpass", freq: 2500 }, { type: "distortion", amount: 0.3 }, { type: "crackle", level: 0.05 }] },
  { value: "radio", label: "רדיו", group: "אופי", nodes: [{ type: "highpass", freq: 250 }, { type: "lowpass", freq: 3800 }, { type: "distortion", amount: 0.12 }, { type: "compressor", threshold: -28, ratio: 6 }] },
  { value: "vinyl", label: "תקליט וינטג׳", group: "אופי", nodes: [{ type: "highpass", freq: 90 }, { type: "lowpass", freq: 6500 }, { type: "vibrato", rate: 0.55, depth: 0.0018 }, { type: "crackle", level: 0.09 }] },
  { value: "megaphone", label: "מגפון", group: "אופי", nodes: [{ type: "highpass", freq: 500 }, { type: "lowpass", freq: 3200 }, { type: "peaking", freq: 1500, gain: 6 }, { type: "distortion", amount: 0.5 }, { type: "gain", db: -8 }] },
  { value: "underwater", label: "מתחת למים", group: "אופי", nodes: [{ type: "lowpass", freq: 650 }, { type: "vibrato", rate: 0.8, depth: 0.003 }, { type: "reverb", seconds: 1.4, mix: 0.25 }] },
  { value: "robot", label: "רובוט", group: "אופי", nodes: [{ type: "tremolo", rate: 48, depth: 1 }, { type: "delay", time: 0.011, feedback: 0.55, mix: 0.45 }] },
  { value: "distortion", label: "עיוות / Distortion", group: "אופי", nodes: [{ type: "distortion", amount: 0.55 }] },
  { value: "bitcrush", label: "8-bit / משחקי", group: "אופי", nodes: [{ type: "bitcrush", bits: 5, hold: 6 }] },
  { value: "glitch", label: "גליץ׳ דיגיטלי", group: "אופי", nodes: [{ type: "glitch", density: 0.35 }] },
  { value: "stutter", label: "חזרת פתיחה בלופ (Stutter)", group: "אופי", nodes: [{ type: "stutter", slice: 0.18, repeats: 4 }] },
  { value: "intercom", label: "אינטרקום", group: "אופי", nodes: [{ type: "highpass", freq: 600 }, { type: "lowpass", freq: 2800 }, { type: "peaking", freq: 1400, gain: 7, q: 1.5 }, { type: "distortion", amount: 0.2 }, { type: "gain", db: -3 }] },
  { value: "walkie", label: "מכשיר קשר", group: "אופי", nodes: [{ type: "highpass", freq: 500 }, { type: "lowpass", freq: 2900 }, { type: "bitcrush", bits: 7, hold: 4 }, { type: "distortion", amount: 0.35 }, { type: "crackle", level: 0.05 }, { type: "gain", db: -4 }] },
  { value: "gramophone", label: "גרמופון", group: "אופי", nodes: [{ type: "highpass", freq: 350 }, { type: "lowpass", freq: 3400 }, { type: "peaking", freq: 1100, gain: 5, q: 1 }, { type: "vibrato", rate: 1.3, depth: 0.0022 }, { type: "crackle", level: 0.16 }] },
  { value: "cassette", label: "קסטה", group: "אופי", nodes: [{ type: "lowpass", freq: 9000 }, { type: "vibrato", rate: 0.7, depth: 0.0011 }, { type: "distortion", amount: 0.09 }, { type: "crackle", level: 0.025 }] },
  { value: "smallspeaker", label: "רמקול קטן", group: "אופי", nodes: [{ type: "highpass", freq: 420 }, { type: "lowpass", freq: 7000 }, { type: "peaking", freq: 1700, gain: 4, q: 1.2 }] },
  { value: "nextroom", label: "מעבר לקיר", group: "אופי", nodes: [{ type: "lowpass", freq: 480 }, { type: "lowpass", freq: 700 }, { type: "reverb", seconds: 0.6, mix: 0.2 }, { type: "gain", db: 3 }] },
  { value: "whisper", label: "לחישה", group: "אופי", nodes: [{ type: "whisper" }, { type: "highpass", freq: 300 }] },
  { value: "monotone", label: "קול ממוחשב", group: "אופי", nodes: [{ type: "robotize" }] },
  { value: "ringmod", label: "קול מתכתי", group: "אופי", nodes: [{ type: "ring", freq: 65, mix: 0.75 }, { type: "peaking", freq: 1800, gain: 3 }] },
  { value: "spaceship", label: "הודעה מחללית", group: "אופי", nodes: [{ type: "ring", freq: 32, mix: 0.45 }, { type: "highpass", freq: 300 }, { type: "lowpass", freq: 5000 }, { type: "phaser", rate: 0.25, depth: 600, mix: 0.5 }, { type: "pingpong", time: 0.16, feedback: 0.35, mix: 0.25 }] },
  { value: "tapestop", label: "עצירת סרט בסוף", group: "אופי", nodes: [{ type: "tapestop", seconds: 1.2 }] },
  { value: "reverse", label: "הפוך", group: "אופי", nodes: [{ type: "reverse" }] },

  { value: "pitch", label: "קול גבוה", group: "גובה וסינון", nodes: [{ type: "pitch", semitones: 4 }] },
  { value: "detune", label: "קול נמוך", group: "גובה וסינון", nodes: [{ type: "pitch", semitones: -4 }] },
  { value: "lowpass", label: "מסנן מעביר נמוכים", group: "גובה וסינון", nodes: [{ type: "lowpass", freq: 1200 }] },
  { value: "highpass", label: "מסנן מעביר גבוהים", group: "גובה וסינון", nodes: [{ type: "highpass", freq: 850 }] },
  { value: "giant", label: "ענק", group: "גובה וסינון", nodes: [{ type: "pitch", semitones: -7 }, { type: "lowshelf", freq: 180, gain: 5 }, { type: "reverb", seconds: 1.4, mix: 0.2 }] },
  { value: "tiny", label: "קול זעיר", group: "גובה וסינון", nodes: [{ type: "pitch", semitones: 8 }, { type: "highpass", freq: 250 }] },
  { value: "deeper", label: "קול מעט עמוק יותר", group: "גובה וסינון", nodes: [{ type: "pitch", semitones: -1.5 }, { type: "lowshelf", freq: 170, gain: 2 }] },
  { value: "octave", label: "תוספת אוקטבה נמוכה", group: "גובה וסינון", nodes: [{ type: "harmony", semitones: -12, mix: 0.5 }] },
  { value: "third", label: "הרמוניה, טרצה", group: "גובה וסינון", nodes: [{ type: "harmony", semitones: 4, mix: 0.5 }] },
  { value: "fifth", label: "הרמוניה, קווינטה", group: "גובה וסינון", nodes: [{ type: "harmony", semitones: 7, mix: 0.45 }] },
  { value: "choir", label: "קבוצת קולות", group: "גובה וסינון", nodes: [{ type: "harmony", semitones: 0.3, mix: 0.6 }, { type: "harmony", semitones: -0.35, mix: 0.5 }, { type: "chorus", time: 0.028, depth: 0.005, rate: 0.7, mix: 0.5 }, { type: "reverb", seconds: 1.8, mix: 0.25 }] },
  { value: "midonly", label: "מסנן תחום אמצעי", group: "גובה וסינון", nodes: [{ type: "bandpass", freq: 1300, q: 0.9 }] },
];

const STORAGE_KEY = "voicemaster_custom_effects";
let custom: CustomEffect[] = (() => {
  try { const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); return Array.isArray(value) ? value : []; } catch { return []; }
})();
const persistCustom = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(custom)); } catch { /* אחסון חסום: האפקט זמין עד הרענון */ } };
export const customEffects = () => custom;

const LIMITS: Record<string, [number, number]> = {
  freq: [20, 18000], gain: [-24, 24], q: [0.1, 20], time: [0.001, 1.5], feedback: [0, 0.85], mix: [0, 1], seconds: [0.1, 6],
  amount: [0, 1], threshold: [-80, 0], ratio: [1, 20], depth: [0, 2000], rate: [0.05, 100], value: [-1, 1], db: [-40, 24],
  semitones: [-12, 12], bits: [2, 12], hold: [1, 40], slice: [0.03, 1], repeats: [2, 12], density: [0, 1], level: [0, 0.5],
};
const FIELDS: Record<Primitive["type"], Record<string, number>> = {
  lowpass: { freq: 1200 }, highpass: { freq: 300 }, bandpass: { freq: 1200 }, notch: { freq: 1000 },
  lowshelf: { freq: 200, gain: 3 }, highshelf: { freq: 6000, gain: 3 }, peaking: { freq: 2000, gain: 3 },
  delay: { time: 0.25, feedback: 0.3, mix: 0.35 }, pingpong: { time: 0.3, feedback: 0.4, mix: 0.4 }, reverb: { seconds: 1.5, mix: 0.3 },
  distortion: { amount: 0.3 }, compressor: { threshold: -24, ratio: 4 }, chorus: { time: 0.02, depth: 0.003, rate: 1, mix: 0.5 },
  phaser: { rate: 0.5, depth: 700, mix: 0.6 }, tremolo: { rate: 6, depth: 0.5 }, vibrato: { rate: 5, depth: 0.0015 }, widen: { time: 0.014 },
  pan: { value: 0 }, gain: { db: 0 }, pitch: { semitones: 0 }, bitcrush: { bits: 6, hold: 4 }, gate: { threshold: -40 },
  stutter: { slice: 0.18, repeats: 4 }, glitch: { density: 0.3 }, crackle: { level: 0.08 }, reverse: {},
  autopan: { rate: 0.4, depth: 0.8 }, ring: { freq: 60, mix: 0.6 }, wah: { freq: 900, depth: 600, rate: 1.5 }, exciter: { freq: 5000, amount: 0.3, mix: 0.2 }, harmony: { semitones: 7, mix: 0.4 },
  denoise: { amount: 0.8 }, deess: { amount: 0.7 }, level: { amount: 0.8 }, tapestop: { seconds: 1.2 }, whisper: {}, robotize: {},
};
export const PRIMITIVE_TYPES = Object.keys(FIELDS) as Primitive["type"][];

/** מאמת הגדרת אפקט שהגיעה מהסוכן: סוגים מוכרים בלבד וערכים בטווח בטוח. */
export function sanitizeNodes(nodes: unknown): Primitive[] {
  if (!Array.isArray(nodes)) return [];
  return nodes.slice(0, 12).flatMap((node: any): Primitive[] => {
    const fields = FIELDS[node?.type as Primitive["type"]];
    if (!fields) return [];
    const result: Record<string, unknown> = { type: node.type };
    for (const [name, fallback] of Object.entries(fields)) {
      const [min, max] = LIMITS[name], value = Number(node[name] ?? fallback);
      result[name] = Math.min(max, Math.max(min, Number.isFinite(value) ? value : fallback));
    }
    if (["chorus", "vibrato"].includes(node.type)) result.depth = Math.min(0.02, result.depth as number);
    if (["tremolo", "autopan"].includes(node.type)) result.depth = Math.min(1, result.depth as number);
    if (Number.isFinite(Number(node.q)) && node.q !== undefined) result.q = Math.min(20, Math.max(0.1, Number(node.q)));
    return [result as unknown as Primitive];
  });
}

export function saveCustomEffect(label: string, nodes: Primitive[]): CustomEffect {
  const existing = custom.find((e) => e.label === label);
  const effect = { id: existing?.id ?? `fx_${Date.now().toString(36)}`, label, nodes };
  custom = [...custom.filter((e) => e.id !== effect.id), effect];
  persistCustom();
  return effect;
}
export function deleteCustomEffect(id: string) {
  custom = custom.filter((e) => e.id !== id);
  persistCustom();
}

export const allEffects = (): EffectDef[] => [...EFFECTS, ...custom.map((e) => ({ value: e.id, label: e.label, group: "אפקטים שלי", nodes: e.nodes }))];
export const effectDef = (type: string) => allEffects().find((e) => e.value === type);
export const effectLabel = (type: string) => effectDef(type)?.label ?? type;

// ───────────── עיבוד ברמת הדגימות ─────────────

const BUFFER_TYPES = new Set(["pitch", "bitcrush", "gate", "stutter", "glitch", "crackle", "reverse", "harmony", "denoise", "deess", "level", "tapestop", "whisper", "robotize"]);
const refNodes = (refs: ClipEffectRef[]) => refs.flatMap((ref) => (effectDef(ref.type)?.nodes ?? []).map((node) => ({ node, amount: ref.amount })));

/** אפקט שפועל בזמן אמת, ולכן אפשר לשים אותו על ערוץ שלם. */
export const isLiveEffect = (type: string) => !(effectDef(type)?.nodes ?? []).some((n) => BUFFER_TYPES.has(n.type));
export const hasBufferEffects = (refs: ClipEffectRef[]) => refNodes(refs).some(({ node }) => BUFFER_TYPES.has(node.type));
export const isReversed = (refs: ClipEffectRef[]) => refNodes(refs).filter(({ node }) => node.type === "reverse").length % 2 === 1;

export function applyBufferEffects(input: Channels, rate: number, refs: ClipEffectRef[]): Channels {
  let ch = input;
  const blend = (wet: Channels, amount: number) => amount >= 0.999 ? wet : ch.map((dry, c) => dry.map((v, i) => v + (wet[c][i] - v) * amount));
  for (const { node, amount } of refNodes(refs)) {
    switch (node.type) {
      case "reverse": ch = reverse(ch); break;
      case "pitch": ch = pitchShift(ch, rate, node.semitones * amount); break;
      case "bitcrush": ch = blend(bitcrush(ch, node.bits, Math.round(node.hold)), amount); break;
      case "gate": ch = blend(noiseGate(ch, rate, node.threshold), amount); break;
      case "stutter": ch = stutter(ch, rate, node.slice, Math.max(2, Math.round(node.repeats * amount))); break;
      case "glitch": ch = glitch(ch, rate, node.density * amount); break;
      case "crackle": ch = crackle(ch, rate, node.level * amount); break;
      case "harmony": ch = harmony(ch, rate, node.semitones, node.mix * amount); break;
      case "denoise": ch = denoise(ch, node.amount * amount); break;
      case "deess": ch = deess(ch, rate, node.amount * amount); break;
      case "level": ch = level(ch, rate, node.amount * amount); break;
      case "tapestop": ch = tapeStop(ch, rate, node.seconds * Math.max(0.2, amount)); break;
      case "whisper": ch = blend(whisper(ch), amount); break;
      case "robotize": ch = blend(robotize(ch), amount); break;
    }
  }
  return ch;
}

// ───────────── גרף Web Audio ─────────────

const impulses = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
export function impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  let cache = impulses.get(ctx);
  if (!cache) { cache = new Map(); impulses.set(ctx, cache); }
  const key = seconds.toFixed(2);
  let buffer = cache.get(key);
  if (!buffer) {
    const length = Math.ceil(ctx.sampleRate * seconds);
    buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c), random = seeded(101 + c);
      let smooth = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        smooth += (random() * 2 - 1 - smooth) * (0.85 - 0.6 * t);
        data[i] = smooth * (1 - t) ** 3 * Math.min(1, i / (ctx.sampleRate * 0.004));
      }
    }
    cache.set(key, buffer);
  }
  return buffer;
}

export function distortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(2049), k = 1 + amount * 40, norm = Math.tanh(k);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / 1024) - 1) * k) / norm;
  return curve;
}

interface Stage { input: AudioNode; output: AudioNode }

/** בונה את שרשרת האפקטים של קליפ. scheduled מקבל מתנדים שיש להפעיל ולעצור עם הקליפ. */
export function buildEffectChain(ctx: BaseAudioContext, refs: ClipEffectRef[], scheduled: OscillatorNode[]): Stage | null {
  const stages: Stage[] = [];
  const gain = (value: number) => { const g = ctx.createGain(); g.gain.value = value; return g; };
  const lfo = (rate: number, depth: number, target: AudioParam) => {
    const osc = ctx.createOscillator(), amount = gain(depth);
    osc.frequency.value = rate; osc.connect(amount); amount.connect(target); scheduled.push(osc);
  };
  const mixed = (wetIn: AudioNode, wetOut: AudioNode, mix: number, dry = 1): Stage => {
    const input = gain(1), output = gain(1), d = gain(dry), w = gain(mix);
    input.connect(d); d.connect(output); input.connect(wetIn); wetOut.connect(w); w.connect(output);
    return { input, output };
  };
  for (const { node, amount } of refNodes(refs)) {
    switch (node.type) {
      case "lowpass": case "highpass": case "bandpass": case "notch": {
        const f = ctx.createBiquadFilter();
        f.type = node.type; f.frequency.value = node.freq; f.Q.value = node.q ?? 0.707;
        stages.push(amount >= 0.999 ? { input: f, output: f } : mixed(f, f, amount, 1 - amount));
        break;
      }
      case "lowshelf": case "highshelf": case "peaking": {
        const f = ctx.createBiquadFilter();
        f.type = node.type; f.frequency.value = node.freq; f.gain.value = node.gain * amount;
        if (node.type === "peaking") f.Q.value = node.q ?? 1;
        stages.push({ input: f, output: f });
        break;
      }
      case "gain": { const g = gain(10 ** ((node.db * amount) / 20)); stages.push({ input: g, output: g }); break; }
      case "pan": { const p = ctx.createStereoPanner(); p.pan.value = node.value * amount; stages.push({ input: p, output: p }); break; }
      case "delay": {
        const d = ctx.createDelay(2), fb = gain(node.feedback);
        d.delayTime.value = node.time; d.connect(fb); fb.connect(d);
        stages.push(mixed(d, d, node.mix * amount));
        break;
      }
      case "pingpong": {
        const left = ctx.createDelay(2), right = ctx.createDelay(2), fb = gain(node.feedback), merge = ctx.createChannelMerger(2), mono = gain(1);
        mono.channelCount = 1; mono.channelCountMode = "explicit";
        left.delayTime.value = right.delayTime.value = node.time;
        mono.connect(left); left.connect(right); right.connect(fb); fb.connect(left);
        left.connect(merge, 0, 0); right.connect(merge, 0, 1);
        stages.push(mixed(mono, merge, node.mix * amount));
        break;
      }
      case "reverb": {
        const c = ctx.createConvolver();
        c.buffer = impulse(ctx, node.seconds);
        stages.push(mixed(c, c, node.mix * amount * 1.6, 1 - node.mix * amount * 0.35));
        break;
      }
      case "distortion": {
        const shaper = ctx.createWaveShaper(), post = gain(1 - node.amount * amount * 0.45);
        shaper.curve = distortionCurve(node.amount * amount); shaper.oversample = "2x"; shaper.connect(post);
        stages.push({ input: shaper, output: post });
        break;
      }
      case "compressor": {
        const c = ctx.createDynamicsCompressor();
        c.threshold.value = node.threshold * amount; c.ratio.value = 1 + (node.ratio - 1) * amount;
        c.knee.value = node.ratio >= 15 ? 0 : 12; c.attack.value = 0.004; c.release.value = 0.16;
        stages.push({ input: c, output: c });
        break;
      }
      case "chorus": {
        const d = ctx.createDelay(0.1);
        d.delayTime.value = node.time; lfo(node.rate, node.depth, d.delayTime);
        if (node.feedback) { const fb = gain(node.feedback); d.connect(fb); fb.connect(d); }
        stages.push(mixed(d, d, node.mix * amount, 1 - node.mix * amount * 0.4));
        break;
      }
      case "phaser": {
        const filters = [350, 800, 1500, 2600].map((freq) => {
          const f = ctx.createBiquadFilter();
          f.type = "allpass"; f.frequency.value = freq; lfo(node.rate, Math.min(node.depth, freq * 0.7), f.frequency);
          return f;
        });
        filters.reduce((a, b) => { a.connect(b); return b; });
        stages.push(mixed(filters[0], filters[3], node.mix * amount));
        break;
      }
      case "tremolo": { const g = gain(1 - (node.depth * amount) / 2); lfo(node.rate, (node.depth * amount) / 2, g.gain); stages.push({ input: g, output: g }); break; }
      case "vibrato": { const d = ctx.createDelay(0.1); d.delayTime.value = 0.008; lfo(node.rate, node.depth * amount, d.delayTime); stages.push({ input: d, output: d }); break; }
      case "autopan": { const p = ctx.createStereoPanner(); lfo(node.rate, node.depth * amount, p.pan); stages.push({ input: p, output: p }); break; }
      case "ring": { const g = gain(0); lfo(node.freq, 1.4, g.gain); stages.push(mixed(g, g, node.mix * amount, 1 - node.mix * amount)); break; }
      case "wah": {
        const f = ctx.createBiquadFilter();
        f.type = "bandpass"; f.frequency.value = node.freq; f.Q.value = node.q ?? 4; lfo(node.rate, Math.min(node.depth, node.freq * 0.85), f.frequency);
        stages.push(mixed(f, f, amount * 1.6, 1 - amount * 0.75));
        break;
      }
      case "exciter": {
        const f = ctx.createBiquadFilter(), shaper = ctx.createWaveShaper();
        f.type = "highpass"; f.frequency.value = node.freq; shaper.curve = distortionCurve(node.amount); shaper.oversample = "2x"; f.connect(shaper);
        stages.push(mixed(f, shaper, node.mix * amount));
        break;
      }
      case "widen": {
        const input = gain(1), split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2), d = ctx.createDelay(0.1);
        input.channelCount = 2; input.channelCountMode = "explicit"; d.delayTime.value = node.time * amount;
        input.connect(split); split.connect(merge, 0, 0); split.connect(d, 1); d.connect(merge, 0, 1);
        stages.push({ input, output: merge });
        break;
      }
    }
  }
  if (!stages.length) return null;
  stages.reduce((a, b) => { a.output.connect(b.input); return b; });
  return { input: stages[0].input, output: stages[stages.length - 1].output };
}

/** כמה זמן האפקטים ממשיכים להישמע אחרי סוף הקליפ. */
export function effectTail(refs: ClipEffectRef[]): number {
  return refNodes(refs).reduce((tail, { node }) => Math.max(tail,
    node.type === "reverb" ? node.seconds * 0.8 : node.type === "delay" || node.type === "pingpong" ? node.time * (1 + 5 * node.feedback) : 0), 0);
}
