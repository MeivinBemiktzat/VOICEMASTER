import { useSyncExternalStore } from "react";
import { audioContext, Mixer, projectTail } from "./engine";
import { getStudio, patternsReady, subscribeStudio } from "./store";
import { projectEnd, type Project } from "./types";

type Status = "stopped" | "loading" | "playing";
const listeners = new Set<() => void>();
const frames = new Set<(time: number) => void>();
let status: Status = "stopped";
let position = 0, startedAt = 0, startedFrom = 0, token = 0;
let mixer: Mixer | null = null, timer: ReturnType<typeof setInterval> | undefined, raf = 0, resync: ReturnType<typeof setTimeout> | undefined;
let current: Project | null = null, currentSources: unknown = null, looping = false, nextClick = 0;
let openEnded = false;

const emit = () => listeners.forEach((l) => l());
const LEAD = 0.06;

export const playbackStatus = () => status;
export const usePlayback = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, playbackStatus);
export const playhead = () => (status === "playing" ? Math.max(startedFrom, startedFrom + audioContext().currentTime - startedAt) : position);
/** מתעדכן בכל פריים בלי לרנדר את React מחדש. */
export function onPlayhead(listener: (time: number) => void) { frames.add(listener); listener(playhead()); return () => { frames.delete(listener); }; }
const notify = () => { const time = playhead(); frames.forEach((f) => f(time)); };
export const meters = () => mixer;

function loopFrame() { notify(); if (status === "playing") raf = requestAnimationFrame(loopFrame); }

/** live: תזמון מחדש תוך כדי השמעה, בלי לשבור את רצף הזמן גם אם ההכנה נמשכת. */
async function start(from: number, live = false) {
  const mine = ++token, ctx = audioContext();
  await patternsReady();
  if (mine !== token) return;
  const { project, sources } = getStudio();
  if (ctx.state !== "running") await ctx.resume();
  if (!mixer) mixer = new Mixer(ctx, true);
  mixer.update(project, false);
  current = project; currentSources = sources;
  await mixer.schedule(project, sources, () => ctx.currentTime + LEAD, () => (live ? playhead() + LEAD : from), () => mine === token);
  if (mine !== token || live) return;
  startedAt = ctx.currentTime + LEAD; startedFrom = from; position = from;
  nextClick = Math.ceil((from - 0.001) / (60 / project.bpm));
  if (status !== "playing") { status = "playing"; emit(); cancelAnimationFrame(raf); loopFrame(); }
}

/** נקישת מטרונום. פעימה ראשונה בתיבה גבוהה יותר. */
export function click(at: number, strong: boolean) {
  const ctx = audioContext(), osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.frequency.value = strong ? 1760 : 1175;
  gain.gain.setValueAtTime(strong ? 0.35 : 0.2, at); gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
  osc.connect(gain); gain.connect(ctx.destination); osc.start(at); osc.stop(at + 0.06);
}
function metronome(project: Project) {
  const beat = 60 / project.bpm, base = startedAt - startedFrom, now = audioContext().currentTime;
  if (!getStudio().view.metronome) { nextClick = Math.ceil(playhead() / beat); return; }
  if (Math.abs(nextClick * beat - playhead()) > beat * 2) nextClick = Math.ceil(playhead() / beat);
  while (base + nextClick * beat < now + 0.12) { const at = base + nextClick * beat; if (at >= now - 0.01) click(Math.max(now, at), nextClick % project.beats === 0); nextClick++; }
}
/** ספירת תיבה אחת לפני הקלטה. */
export async function countIn(): Promise<void> {
  const { bpm, beats } = getStudio().project, ctx = audioContext(), beat = 60 / bpm;
  if (ctx.state !== "running") await ctx.resume();
  const at = ctx.currentTime + 0.05;
  for (let i = 0; i < beats; i++) click(at + i * beat, i === 0);
  await new Promise((resolve) => setTimeout(resolve, (beats * beat + 0.05) * 1000));
}

/** openEnded: ממשיך גם אחרי סוף הפרויקט (לצורך הקלטה). */
export async function play(from = position, options: { openEnded?: boolean } = {}) {
  const { project } = getStudio(), end = projectEnd(project);
  openEnded = !!options.openEnded;
  if (!openEnded && end <= 0) return;
  let at = from;
  if (project.loop && !openEnded && (at < project.loop.start || at >= project.loop.end)) at = project.loop.start;
  else if (!openEnded && at >= end - 0.02) at = 0;
  position = at;
  if (status === "stopped") { status = "loading"; emit(); }
  try { await start(at); } catch (error) { stop(); throw error; }
  clearInterval(timer);
  timer = setInterval(() => {
    if (status !== "playing") return;
    const time = playhead(), { project: now } = getStudio();
    metronome(now);
    if (now.loop && !openEnded && time >= now.loop.end) { if (!looping) { looping = true; void start(now.loop.start).finally(() => { looping = false; }); } }
    else if (!openEnded && time >= projectEnd(now) + Math.max(0.4, projectTail(now))) { stop(); seek(0); }
  }, 25);
}
export function stop() {
  if (status === "stopped") return;
  position = playhead(); token++; openEnded = false; looping = false;
  status = "stopped";
  clearInterval(timer); clearTimeout(resync); cancelAnimationFrame(raf);
  mixer?.dispose(); mixer = null; current = null;
  emit(); notify();
}
export const toggle = () => (status === "stopped" ? play() : Promise.resolve(stop()));
export function seek(time: number) {
  position = Math.max(0, time);
  if (status === "playing") { startedFrom = position; startedAt = audioContext().currentTime; void start(position); }
  notify();
}

// עריכה בזמן השמעה: ערוצים מתעדכנים מיד, ושינוי בקליפים מתוזמן מחדש מהנקודה הנוכחית.
subscribeStudio(() => {
  const { project, sources } = getStudio();
  if (status !== "playing" || !mixer || (project === current && sources === currentSources)) return;
  const previous = current, redrawn = sources !== currentSources;
  current = project; currentSources = sources;
  if (previous?.id !== project.id) return stop();
  mixer.update(project);
  if (redrawn || previous.clips !== project.clips || previous.tracks !== project.tracks && previous.tracks.some((t, i) => t.duck !== project.tracks[i]?.duck || t.duckAttack !== project.tracks[i]?.duckAttack || t.duckRelease !== project.tracks[i]?.duckRelease || t.duckSensitivity !== project.tracks[i]?.duckSensitivity || t.mute !== project.tracks[i]?.mute || t.role !== project.tracks[i]?.role || t.automation !== project.tracks[i]?.automation)) {
    clearTimeout(resync);
    resync = setTimeout(() => { if (status === "playing") void start(0, true); }, 140);
  }
});
