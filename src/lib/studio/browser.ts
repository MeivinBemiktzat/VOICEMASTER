import { useSyncExternalStore } from "react";
import type { Track } from "../types";
import { createSoundEffect } from "../sfx";
import { loadSounds, soundBlob } from "../soundLibrary";
import { composeMood, MOODS, renderMusic } from "../music";
import { audioContext, decodeBlob, peaksOf, sourceBuffer } from "./engine";
import { isLiveEffect } from "./effects";
import { beatPattern, makeChannel, makePattern, mapPattern, planToPattern } from "./patterns";
import { renderPattern } from "./instruments";
import * as studio from "./store";
import * as player from "./player";
import { stopPattern } from "./patternPlayer";
import { PATTERN_PREFIX, projectEnd, type Clip } from "./types";

/** פריט בדפדפן האולפן. אפשר להאזין לו, להוסיף אותו בלחיצה או לגרור אותו לציר. */
export type BrowserItem =
  | { type: "track" | "source" | "sound" | "sfx" | "beat" | "mood" | "pattern" | "effect"; id: string; name: string }
  | { type: "instrument"; id: string; name: string };
/** קובצי שמע, וגם וידאו שממנו נלקח פס הקול. הסיומות עוזרות במכשירים שלא מזהים את סוג הקובץ. */
export const MEDIA_FILES = "audio/*,video/mp4,video/webm,video/quicktime,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac";
export const DRAG_TYPE = "application/x-voicemaster-item";

type Preview = { name: string; key: string; peaks: Float32Array | null; duration: number; playing: boolean; error?: boolean };
let preview: Preview | null = null, node: AudioBufferSourceNode | null = null, token = 0, startedAt = 0;
const listeners = new Set<() => void>(), cache = new Map<string, Promise<AudioBuffer>>();
const set = (next: Preview | null) => { preview = next; listeners.forEach((l) => l()); };
export const usePreview = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => preview);
export const previewPosition = () => (preview?.playing ? Math.max(0, audioContext().currentTime - startedAt) : 0);
export const itemKey = (item: BrowserItem) => `${item.type}:${item.id}`;

async function itemBuffer(item: BrowserItem, tracks: Track[]): Promise<AudioBuffer> {
  const { sources, project } = studio.getStudio();
  if (item.type === "source") return sourceBuffer(sources.get(item.id)!);
  if (item.type === "pattern") { await studio.patternsReady(); return sourceBuffer(studio.getStudio().sources.get(PATTERN_PREFIX + item.id)!); }
  if (item.type === "beat") return renderPattern({ ...beatPattern(item.id), bars: 2, channels: beatPattern(item.id).channels.map((c) => ({ ...c, notes: [...c.notes, ...c.notes.map((n) => ({ ...n, step: n.step + project.beats * 4 }))] })) }, project, async () => undefined);
  const key = itemKey(item);
  let promise = cache.get(key);
  if (!promise) {
    promise = (async () => decodeBlob(item.type === "sound" ? await soundBlob(item.id) : item.type === "sfx" ? await createSoundEffect(item.id) : item.type === "mood" ? await renderMusic(composeMood(item.id, 14)) : tracks.find((t) => t.id === item.id)!.blob))();
    cache.set(key, promise); promise.catch(() => cache.delete(key));
    if (cache.size > 24) cache.delete(cache.keys().next().value!);
  }
  return promise;
}
export function stopPreview() { token++; try { node?.stop(); } catch { /* הסתיים */ } node = null; if (preview?.playing) set({ ...preview, playing: false }); }
export async function togglePreview(item: BrowserItem, tracks: Track[]) {
  const key = itemKey(item);
  if (preview?.key === key && preview.playing) return stopPreview();
  stopPreview(); stopPattern(); player.stop();
  const mine = ++token;
  set({ name: item.name, key, peaks: preview?.key === key ? preview.peaks : null, duration: 0, playing: true });
  try {
    const ctx = audioContext();
    if (ctx.state !== "running") await ctx.resume();
    const buffer = await itemBuffer(item, tracks);
    if (mine !== token) return;
    node = ctx.createBufferSource(); node.buffer = buffer; node.connect(ctx.destination);
    node.onended = () => { if (mine === token) { node = null; if (preview) set({ ...preview, playing: false }); } };
    node.start(); startedAt = ctx.currentTime;
    set({ name: item.name, key, peaks: peaksOf(buffer), duration: buffer.duration, playing: true });
  } catch (error) { if (mine === token) { set(null); throw error; } }
}

/** מוסיף פריט לפרויקט. at חסר = המקום הטבעי שלו. */
export async function placeItem(item: BrowserItem, tracks: Track[], at: { start?: number; trackId?: string } = {}): Promise<Clip | null> {
  stopPreview();
  const { sources, project } = studio.getStudio();
  if (item.type === "track") { const t = tracks.find((x) => x.id === item.id); if (!t) throw new Error("ההקלטה לא נמצאה."); return studio.addAudio({ blob: t.blob, name: t.title, kind: t.kind, origin: `track:${t.id}` }, at); }
  if (item.type === "source") { const s = sources.get(item.id); if (!s) throw new Error("הקובץ לא נמצא."); return studio.placeSource(s, at); }
  if (item.type === "sound") return placeSound(item.id, at);
  if (item.type === "sfx") return studio.addAudio({ blob: await createSoundEffect(item.id), name: item.name, kind: "effect", origin: `sfx:${item.id}` }, { ...at, start: at.start ?? player.playhead() });
  if (item.type === "pattern") return studio.placePattern(item.id, at)[0];
  if (item.type === "beat") { const p = studio.addPattern({ ...beatPattern(item.id) }); return studio.placePattern(p.id, { ...at, repeat: 4 })[0]; }
  if (item.type === "mood") {
    const seconds = Math.min(600, Math.max(20, projectEnd(project) - (at.start ?? 0) + 1.5));
    return studio.addAudio({ blob: await renderMusic(composeMood(item.id, seconds, Math.floor(Math.random() * 1e6))), name: `מוזיקה: ${item.name}`, kind: "music" }, { ...at, start: at.start ?? 0 });
  }
  if (item.type === "effect") {
    if (!isLiveEffect(item.id)) throw new Error("האפקט הזה פועל על קליפ בודד. סמנו קליפ והוסיפו אותו בפאנל העריכה.");
    const id = at.trackId ?? studio.getStudio().selectedTrack, track = project.tracks.find((t) => t.id === id);
    if (!track) throw new Error("בחרו ערוץ, או גררו את האפקט אל ערוץ.");
    if (!track.effects.some((e) => e.type === item.id)) studio.updateTrack(track.id, { effects: [...track.effects, { type: item.id, amount: 1 }] }, `אפקט ${item.name}`);
    studio.setStudio({ selectedTrack: track.id, selection: [] });
    return null;
  }
  addInstrument(item.id);
  return null;
}
/** צליל מהמאגר. מנגינה מתחילה בתחילת הציר, וצליל קצר בסמן הנגינה. */
export async function placeSound(id: string, at: { start?: number; trackId?: string } = {}): Promise<Clip> {
  const sound = (await loadSounds()).find((s) => s.id === id);
  if (!sound) throw new Error("הצליל לא נמצא במאגר.");
  const music = sound.cat === "music";
  return studio.addAudio({ blob: await soundBlob(id), name: sound.name, kind: music ? "music" : "effect", origin: `sound:${id}` }, { ...at, start: at.start ?? (music ? 0 : player.playhead()) });
}
export function addInstrument(preset: string, patch: Parameters<typeof makeChannel>[2] = {}) {
  const channel = makeChannel(preset, [], patch), pattern = studio.activePattern();
  if (!pattern) studio.addPattern(makePattern("תבנית 1", [channel]));
  else studio.commit(`כלי: ${channel.name}`, (p) => mapPattern(p, pattern.id, (x) => ({ ...x, channels: [...x.channels, channel] })));
  studio.setStudio({ activeChannel: channel.id });
  studio.setView({ dock: "rack" });
  return channel;
}
/** פותח מוזיקה מוכנה כתבנית תווים, כדי לערוך כל תו. */
export function editableMood(id: string) {
  const mood = MOODS.find((m) => m.id === id) ?? MOODS[0], { project } = studio.getStudio();
  const plan = composeMood(mood.id, 60, Math.floor(Math.random() * 1e6));
  // התיבות הראשונות דלילות בכוונה, ולכן לוקחים שמונה תיבות מאמצע היצירה.
  const from = (60 / plan.tempo) * 16, notes = plan.notes.filter((n) => n.start >= from - 0.02).map((n) => ({ ...n, start: Math.max(0, n.start - from) }));
  return studio.addPattern(planToPattern({ ...plan, notes }, mood.label, Math.max(1, Math.floor(32 / project.beats)), project.beats));
}
