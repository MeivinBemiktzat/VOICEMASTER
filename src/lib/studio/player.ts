import { useSyncExternalStore } from "react";
import { audioContext, Mixer } from "./engine";
import { getStudio, subscribeStudio } from "./store";
import { projectEnd, type Project } from "./types";

type Status = "stopped" | "loading" | "playing";
const listeners = new Set<() => void>();
const frames = new Set<(time: number) => void>();
let status: Status = "stopped";
let position = 0, startedAt = 0, startedFrom = 0, token = 0;
let mixer: Mixer | null = null, timer: ReturnType<typeof setInterval> | undefined, raf = 0, resync: ReturnType<typeof setTimeout> | undefined;
let current: Project | null = null;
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
  const mine = ++token, { project, sources } = getStudio(), ctx = audioContext();
  if (ctx.state !== "running") await ctx.resume();
  if (!mixer) mixer = new Mixer(ctx, true);
  mixer.update(project, false);
  current = project;
  await mixer.schedule(project, sources, () => ctx.currentTime + LEAD, () => (live ? playhead() + LEAD : from), () => mine === token);
  if (mine !== token || live) return;
  startedAt = ctx.currentTime + LEAD; startedFrom = from; position = from;
  if (status !== "playing") { status = "playing"; emit(); cancelAnimationFrame(raf); loopFrame(); }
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
    if (now.loop && !openEnded && time >= now.loop.end) void start(now.loop.start);
    else if (!openEnded && time >= projectEnd(now) + 0.4) { stop(); seek(0); }
  }, 25);
}
export function stop() {
  if (status === "stopped") return;
  position = playhead(); token++; openEnded = false;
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
  const { project } = getStudio();
  if (status !== "playing" || !mixer || project === current) return;
  const previous = current;
  current = project;
  if (previous?.id !== project.id) return stop();
  mixer.update(project);
  if (previous.clips !== project.clips || previous.tracks !== project.tracks && previous.tracks.some((t, i) => t.duck !== project.tracks[i]?.duck || t.mute !== project.tracks[i]?.mute || t.role !== project.tracks[i]?.role)) {
    clearTimeout(resync);
    resync = setTimeout(() => { if (status === "playing") void start(0, true); }, 140);
  }
});
