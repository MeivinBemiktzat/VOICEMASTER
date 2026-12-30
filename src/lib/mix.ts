/** קריינות על מוזיקה בלי להיכנס לאולפן: בונה פרויקט זמני ומעבד אותו באותו מנוע. */
import { makeProject, makeTrack, newId } from "./studio/edits";
import { audioPeaks } from "./studio/longAudio";
import { renderFile } from "./studio/render";
import type { ExportFormat } from "./studio/exporter";
import { PEAK_RATE, type Clip, type Project, type Source } from "./studio/types";

export interface MixFile { blob: Blob; name: string }
export interface MixSettings {
  voice: number; music: number; /** כמה דציבלים המוזיקה יורדת */ duck: number; attack: number; release: number; hold: number; /** 0 עד 1 */ sensitivity: number;
  /** שניות מוזיקה לפני הקריינות ואחריה */ intro: number; outro: number; fadeIn: number; fadeOut: number; loop: boolean;
}
export const MIX_DEFAULTS: MixSettings = { voice: 1, music: 0.7, duck: 14, attack: 0.3, release: 1.2, hold: 0.25, sensitivity: 0.5, intro: 3, outro: 4, fadeIn: 1, fadeOut: 3, loop: true };
export const MIX_PRESETS: Array<{ label: string; hint: string; set: Partial<MixSettings> }> = [
  { label: "עדין", hint: "המוזיקה נשארת נוכחת", set: { duck: 8, attack: 0.5, release: 1.8, hold: 0.4 } },
  { label: "מאוזן", hint: "מתאים לרוב ההקלטות", set: { duck: 14, attack: 0.3, release: 1.2, hold: 0.25 } },
  { label: "ברור מאוד", hint: "הדיבור לפני הכול", set: { duck: 22, attack: 0.2, release: 0.9, hold: 0.3 } },
  { label: "שיעור ארוך", hint: "בלי קפיצות בין משפטים", set: { duck: 18, attack: 0.6, release: 3, hold: 1 } },
];
export async function mixSource({ blob, name }: MixFile, kind: Source["kind"], onProgress?: (fraction: number) => void): Promise<Source> {
  const read = await audioPeaks(blob, PEAK_RATE, onProgress).catch(() => { throw new Error(`הדפדפן לא הצליח לקרוא את "${name}". נסו קובץ MP3 או WAV.`); });
  if (read.duration < 0.05) throw new Error(`הקובץ "${name}" ריק או קצר מדי.`);
  return { id: newId(), name, kind, blob, ...read, createdAt: Date.now() };
}
export function buildMix(voice: Source, music: Source, s: MixSettings, title = "קריינות על מוזיקה"): { project: Project; sources: Map<string, Source> } {
  const project = makeProject("mix", title), voiceTrack = { ...makeTrack("voice"), volume: s.voice }, musicTrack = { ...makeTrack("music"), volume: s.music, duck: s.duck, duckAttack: s.attack, duckRelease: s.release, duckHold: s.hold, duckSensitivity: s.sensitivity };
  const clip = (source: Source, trackId: string, start: number, length: number, fadeIn: number, fadeOut: number): Clip => ({ id: newId(), trackId, sourceId: source.id, name: source.name, kind: source.kind, start, offset: 0, length, speed: 1, keepPitch: true, pitch: 0, gain: 1, fadeIn, fadeOut, muted: false, effects: [] });
  const end = s.intro + voice.duration + s.outro, clips = [clip(voice, voiceTrack.id, s.intro, voice.duration, 0, 0)];
  for (let at = 0, n = 0; at < end - 0.05 && n < 2000; n++) {
    const length = Math.min(music.duration, end - at), more = s.loop && at + length < end - 0.05, blend = Math.min(1.5, length / 4);
    clips.push(clip(music, musicTrack.id, at, length, n ? blend : Math.min(s.fadeIn, length / 2), more ? blend : Math.min(s.fadeOut, length / 2)));
    if (!more) break;
    at += Math.max(0.05, length - blend);
  }
  return { project: { ...project, tracks: [voiceTrack, musicTrack], clips }, sources: new Map([[voice.id, voice], [music.id, music]]) };
}
export function renderMixFile(voice: Source, music: Source, settings: MixSettings, options: { format: ExportFormat; range?: { start: number; end: number }; signal?: AbortSignal; onProgress?: (message: string, fraction: number) => void }) {
  const { project, sources } = buildMix(voice, music, settings);
  return renderFile(project, sources, options);
}
/** ממיר כל קובץ שמע ל-MP3, גם ארוך. */
export async function toMp3(file: MixFile, onProgress?: (message: string, fraction: number) => void, signal?: AbortSignal): Promise<Blob> {
  const source = await mixSource(file, "narration", (f) => onProgress?.(`קורא את הקובץ ${Math.round(f * 100)}%`, f / 4)), project = makeProject("convert"), track = makeTrack("voice");
  const clip: Clip = { id: newId(), trackId: track.id, sourceId: source.id, name: source.name, kind: source.kind, start: 0, offset: 0, length: source.duration, speed: 1, keepPitch: true, pitch: 0, gain: 1, fadeIn: 0, fadeOut: 0, muted: false, effects: [] };
  return (await renderFile({ ...project, tracks: [track], clips: [clip] }, new Map([[source.id, source]]), { dry: true, tail: false, format: "mp3", onProgress, signal })).blob;
}
