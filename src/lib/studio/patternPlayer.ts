import { useSyncExternalStore } from "react";
import { audioContext, sourceBuffer } from "./engine";
import { channelBus, paramsOf, playNote } from "./instruments";
import { impulse } from "./effects";
import * as player from "./player";
import { getStudio, loadSample, patternById, patternsReady } from "./store";
import { PATTERN_PREFIX, patternSeconds, patternSteps, type Channel } from "./types";

/** ניגון תבנית בלולאה בזמן שעורכים אותה, בלי קשר לציר הזמן. */
let playing: string | null = null, startedAt = 0, cycleAt = 0, length = 1, steps = 16, timer: ReturnType<typeof setInterval> | undefined, raf = 0, token = 0;
let sounding: Array<{ source: AudioBufferSourceNode; gain: GainNode }> = [];
const listeners = new Set<() => void>(), frames = new Set<(step: number) => void>();
const emit = () => listeners.forEach((l) => l());
export const playingPattern = () => playing;
export const usePlayingPattern = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, playingPattern);
export function onStep(listener: (step: number) => void) { frames.add(listener); return () => { frames.delete(listener); }; }

function frame() {
  if (!playing) return frames.forEach((f) => f(-1));
  const time = audioContext().currentTime - cycleAt, position = time < 0 ? time + length : time;
  frames.forEach((f) => f(((position % length) / length) * steps));
  raf = requestAnimationFrame(frame);
}
async function cycle(at: number) {
  const mine = token, id = playing, source = id && getStudio().sources.get(PATTERN_PREFIX + id), pattern = patternById(id);
  if (!source || !pattern) return;
  const buffer = await sourceBuffer(source);
  if (mine !== token) return;
  const ctx = audioContext(), node = ctx.createBufferSource(), gain = ctx.createGain();
  node.buffer = buffer; node.connect(gain); gain.connect(ctx.destination); node.start(Math.max(ctx.currentTime, at));
  const item = { source: node, gain };
  sounding.push(item); node.onended = () => { sounding = sounding.filter((s) => s !== item); };
  length = patternSeconds(pattern, getStudio().project); steps = patternSteps(pattern, getStudio().project.beats);
}
export async function playPattern(id: string) {
  stopPattern(); player.stop();
  const mine = token, ctx = audioContext();
  if (ctx.state !== "running") await ctx.resume();
  await patternsReady();
  const pattern = patternById(id);
  if (mine !== token || !pattern) return;
  playing = id; length = patternSeconds(pattern, getStudio().project);
  startedAt = cycleAt = ctx.currentTime + 0.05;
  let next = startedAt;
  const tick = () => {
    const now = ctx.currentTime;
    if (!patternById(id) || player.playbackStatus() !== "stopped") return stopPattern();
    if (now >= next - 0.12) { const at = next; void cycle(at); next = at + patternSeconds(patternById(id)!, getStudio().project); setTimeout(() => { if (playing === id) cycleAt = at; }, Math.max(0, at - now) * 1000); }
  };
  tick(); timer = setInterval(tick, 30); emit(); cancelAnimationFrame(raf); frame();
}
export function stopPattern() {
  token++; clearInterval(timer); cancelAnimationFrame(raf);
  const now = sounding.length ? audioContext().currentTime : 0;
  sounding.forEach(({ source, gain }) => { gain.gain.setTargetAtTime(0, now, 0.01); try { source.stop(now + 0.06); } catch { /* הסתיים */ } });
  sounding = [];
  if (playing) { playing = null; emit(); }
  frames.forEach((f) => f(-1));
}
export const togglePattern = (id: string) => (playing === id ? Promise.resolve(stopPattern()) : playPattern(id));

/** משמיע תו בודד בלחיצה על קליד או על צעד. */
export async function previewNote(channel: Channel, key = channel.root, seconds = 0.35, velocity = 0.8) {
  const ctx = audioContext();
  if (ctx.state !== "running") await ctx.resume();
  const sample = channel.sampleId ? await loadSample(channel.sampleId) : undefined, buffer = sample && await sourceBuffer(sample);
  const out = ctx.createGain(), reverb = ctx.createConvolver();
  reverb.buffer = impulse(ctx, 1.6); reverb.connect(out); out.connect(ctx.destination);
  playNote(ctx, channel, key, velocity, ctx.currentTime + 0.01, seconds, channelBus(ctx, channel, out, reverb, 60 / getStudio().project.bpm), buffer);
  setTimeout(() => out.disconnect(), (seconds + paramsOf(channel).release + 2.5) * 1000);
}
