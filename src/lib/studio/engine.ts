import { clipDuration, clipEnd, patternIdOf, projectEnd, usableDuration, PEAK_RATE, type Clip, type ClipEffectRef, type Project, type Source, type StudioTrack } from "./types";
import { activeRegions, computePeaks, dbToGain, pitchShift, timeStretch } from "./dsp";
import { applyBufferEffects, buildEffectChain, effectTail, hasBufferEffects, impulse, isLiveEffect } from "./effects";

export const RATE = 44100;
let shared: AudioContext | null = null;
export function audioContext(): AudioContext {
  if (!shared || shared.state === "closed") shared = new AudioContext({ sampleRate: RATE, latencyHint: "interactive" });
  return shared;
}

export async function decodeBlob(blob: Blob): Promise<AudioBuffer> {
  if (!blob.size) throw new Error("קובץ השמע ריק.");
  // הקשר לא מקוון מפענח גם בלי לחיצת משתמש, ואינו נחסם בדפדפן.
  try { return await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer()); }
  catch { throw new Error("הדפדפן לא הצליח לקרוא את קובץ השמע. נסו קובץ MP3 או WAV."); }
}

export const channelsOf = (buffer: AudioBuffer) => Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c));
export const peaksOf = (buffer: AudioBuffer) => computePeaks(channelsOf(buffer), buffer.sampleRate, PEAK_RATE);

const decoded = new Map<string, Promise<AudioBuffer>>();
export function sourceBuffer(source: Source): Promise<AudioBuffer> {
  let promise = decoded.get(source.id);
  if (!promise) {
    promise = decodeBlob(source.blob);
    decoded.set(source.id, promise);
    promise.catch(() => decoded.delete(source.id));
  }
  return promise;
}
export const primeSource = (id: string, buffer: AudioBuffer) => decoded.set(id, Promise.resolve(buffer));
/** משחרר מהזיכרון אודיו מפוענח שאינו בשימוש. */
export function releaseSources(keep: Set<string>) {
  for (const id of decoded.keys()) if (!keep.has(id)) decoded.delete(id);
  for (const key of prepared.keys()) if (!keep.has(key.split("|")[0])) prepared.delete(key);
}

export function toAudioBuffer(channels: Float32Array[], rate: number): AudioBuffer {
  const buffer = new AudioBuffer({ numberOfChannels: channels.length, length: Math.max(1, channels[0]?.length ?? 1), sampleRate: rate });
  channels.forEach((data, c) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, c));
  return buffer;
}

interface Prepared { buffer: AudioBuffer; offset: number; rate: number }
const prepared = new Map<string, Promise<AudioBuffer>>();
const needsProcessing = (clip: Clip) => clip.pitch !== 0 || (clip.keepPitch && Math.abs(clip.speed - 1) > 0.001) || hasBufferEffects(clip.effects);

/** מכין את האודיו של הקליפ. עיבוד כבד (גובה, מתיחה, היפוך) נשמר במטמון. */
export async function prepareClip(clip: Clip, source: Source): Promise<Prepared> {
  const buffer = await sourceBuffer(source);
  if (!needsProcessing(clip)) return { buffer, offset: clip.offset, rate: clip.speed };
  const key = [source.id, clip.offset.toFixed(4), clip.length.toFixed(4), clip.speed.toFixed(3), clip.keepPitch, clip.pitch, JSON.stringify(clip.effects)].join("|");
  let promise = prepared.get(key);
  if (!promise) {
    promise = (async () => {
      await new Promise((resolve) => setTimeout(resolve));
      const from = Math.floor(clip.offset * RATE), to = Math.min(buffer.length, Math.ceil((clip.offset + clip.length) * RATE));
      let channels: Float32Array[] = channelsOf(buffer).map((c) => c.slice(from, Math.max(from + 1, to)));
      if (clip.pitch) channels = pitchShift(channels, RATE, clip.pitch, clip.keepPitch ? clip.speed : 1);
      else if (clip.keepPitch) channels = timeStretch(channels, RATE, 1 / clip.speed);
      return toAudioBuffer(applyBufferEffects(channels, RATE, clip.effects), RATE);
    })();
    prepared.set(key, promise);
    if (prepared.size > 40) prepared.delete(prepared.keys().next().value!);
  }
  return { buffer: await promise, offset: 0, rate: clip.keepPitch ? 1 : clip.speed };
}

export const prepareProject = async (project: Project, sources: Map<string, Source>) => {
  for (const clip of project.clips) {
    const source = sources.get(clip.sourceId);
    if (source && !clip.muted) await prepareClip(clip, source);
  }
};

// ───────────── אוטומציה ─────────────

type Point = [time: number, value: number];
export function valueAt(points: Point[], time: number): number {
  if (!points.length) return 1;
  if (time <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [t1, v1] = points[i], [t0, v0] = points[i - 1];
    if (time <= t1) return t1 === t0 ? v1 : v0 + ((v1 - v0) * (time - t0)) / (t1 - t0);
  }
  return points[points.length - 1][1];
}
/** מפעיל נקודות (בזמן ציר) על פרמטר, כשזמן הציר from מושמע ברגע when. */
function automate(param: AudioParam, points: Point[], when: number, from: number) {
  param.setValueAtTime(valueAt(points, from), when);
  for (const [time, value] of points) if (time > from) param.linearRampToValueAtTime(value, when + time - from);
}

function fadePoints(clip: Clip): Point[] {
  const total = clipDuration(clip), points: Point[] = [], steps = 8;
  const fadeIn = Math.min(clip.fadeIn, total), fadeOut = Math.min(clip.fadeOut, total - Math.min(fadeIn, total * 0.95));
  const edge = Math.min(0.003, total / 4);
  if (fadeIn > edge) for (let i = 0; i <= steps; i++) points.push([(fadeIn * i) / steps, Math.sin((Math.PI / 2) * (i / steps))]);
  else points.push([0, 0], [edge, 1]);
  if (fadeOut > edge) for (let i = 0; i <= steps; i++) points.push([total - fadeOut + (fadeOut * i) / steps, Math.cos((Math.PI / 2) * (i / steps))]);
  else points.push([total - edge, 1], [total, 0]);
  return points.map(([t, v]) => [clip.start + t, v]);
}

/** הקטעים שבהם נשמע דיבור על ציר הזמן, לפי הפסגות של קליפי הקול. */
export function speechRegions(project: Project, sources: Map<string, Source>): Array<[number, number]> {
  const solo = project.tracks.some((t) => t.solo);
  const voices = new Set(project.tracks.filter((t) => t.role === "voice" && !t.mute && (!solo || t.solo)).map((t) => t.id));
  const regions: Array<[number, number]> = [];
  for (const clip of project.clips) {
    const source = sources.get(clip.sourceId);
    if (!voices.has(clip.trackId) || clip.muted || !source) continue;
    const slice = source.peaks.subarray(Math.floor(clip.offset * PEAK_RATE), Math.ceil((clip.offset + clip.length) * PEAK_RATE));
    for (const [a, b] of activeRegions(slice, PEAK_RATE, { minGap: 0.7 * clip.speed, pad: 0.05, minLength: 0.08 })) {
      regions.push([clip.start + a / clip.speed, Math.min(clipEnd(clip), clip.start + b / clip.speed)]);
    }
  }
  regions.sort((a, b) => a[0] - b[0]);
  return regions.reduce<Array<[number, number]>>((out, region) => {
    const last = out[out.length - 1];
    if (last && region[0] - last[1] < 0.9) last[1] = Math.max(last[1], region[1]); else out.push([...region]);
    return out;
  }, []);
}

export function duckPoints(regions: Array<[number, number]>, amountDb: number): Point[] {
  const low = dbToGain(-Math.abs(amountDb)), points: Point[] = [[0, 1]];
  for (const [start, end] of regions) {
    const down = Math.max(points[points.length - 1][0], start - 0.28);
    points.push([down, valueAt(points, down)], [Math.max(down + 0.01, start), low], [end + 0.1, low], [end + 0.75, 1]);
  }
  return points;
}

/** קליפ שמגיע עד סוף התבנית ממשיך עם זנב ההדהוד שלה, גם מעל הקליפ הבא. */
export function ringOut(clip: Clip, source: Source): Clip {
  if (!source.tail || !patternIdOf(clip) || clip.fadeOut > 0 || clip.offset + clip.length < usableDuration(source) - 0.02) return clip;
  return { ...clip, length: source.duration - clip.offset };
}

// ───────────── מיקסר ─────────────

interface Strip { input: GainNode; cut: BiquadFilterNode; low: BiquadFilterNode; mid: BiquadFilterNode; high: BiquadFilterNode; comp: DynamicsCompressorNode; pan: StereoPannerNode; fx: Inserts; duck: GainNode; auto: GainNode; volume: GainNode; send: GainNode; meter: AnalyserNode | null }

/** שרשרת אפקטים על ערוץ שלם. נבנית מחדש רק כשהרשימה השתנתה. */
class Inserts {
  readonly input: GainNode; readonly output: GainNode;
  private key = ""; private oscillators: OscillatorNode[] = [];
  constructor(private ctx: BaseAudioContext) { this.input = ctx.createGain(); this.output = ctx.createGain(); this.input.connect(this.output); }
  update(refs: ClipEffectRef[]) {
    const live = refs.filter((r) => isLiveEffect(r.type)), key = JSON.stringify(live);
    if (key === (this.key || "[]")) return;
    this.key = key; this.release(); this.input.disconnect();
    const chain = live.length ? buildEffectChain(this.ctx, live, this.oscillators) : null;
    if (chain) { this.input.connect(chain.input); chain.output.connect(this.output); } else this.input.connect(this.output);
    this.oscillators.forEach((o) => o.start());
  }
  release() { this.oscillators.forEach((o) => { try { o.stop(); } catch { /* כבר נעצר */ } }); this.oscillators = []; }
}

export class Mixer {
  readonly strips = new Map<string, Strip>();
  readonly master: GainNode;
  readonly meter: AnalyserNode;
  private limiter: DynamicsCompressorNode;
  private fx: Inserts;
  private reverb: ConvolverNode;
  private live = new Set<{ stop: (at?: number) => void }>();

  constructor(private ctx: BaseAudioContext, private withMeters: boolean) {
    this.master = ctx.createGain();
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.knee.value = 0; this.limiter.attack.value = 0.002; this.limiter.release.value = 0.12;
    this.meter = ctx.createAnalyser(); this.meter.fftSize = 1024;
    this.reverb = ctx.createConvolver(); this.reverb.buffer = impulse(ctx, 2.4);
    this.reverb.connect(this.master);
    this.fx = new Inserts(ctx);
    this.master.connect(this.fx.input); this.fx.output.connect(this.limiter); this.limiter.connect(this.meter); this.meter.connect(ctx.destination);
  }

  update(project: Project, smooth = true) {
    const set = (param: AudioParam, value: number) => {
      if (smooth) param.setTargetAtTime(value, this.ctx.currentTime, 0.015); else param.value = value;
    };
    const solo = project.tracks.some((t) => t.solo);
    set(this.master.gain, project.master.volume);
    this.fx.update(project.master.effects);
    // מגביל: ב-DynamicsCompressor יחס 1 הוא מעבר חופשי.
    this.limiter.threshold.value = project.master.limiter ? -1.5 : 0;
    this.limiter.ratio.value = project.master.limiter ? 20 : 1;
    for (const track of project.tracks) {
      const strip = this.strips.get(track.id) ?? this.addStrip(track);
      set(strip.volume.gain, track.mute || (solo && !track.solo) ? 0 : track.volume);
      set(strip.pan.pan, track.pan);
      set(strip.low.gain, track.low); set(strip.mid.gain, track.mid); set(strip.high.gain, track.high);
      set(strip.send.gain, track.reverb); set(strip.cut.frequency, track.lowCut || 10);
      strip.fx.update(track.effects);
      strip.comp.threshold.value = -34 * track.compress; strip.comp.ratio.value = 1 + 5 * track.compress;
    }
  }

  private addStrip(track: StudioTrack): Strip {
    const { ctx } = this, filter = (type: BiquadFilterType, freq: number) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; return f; };
    const strip: Strip = {
      input: ctx.createGain(), cut: filter("highpass", 10), fx: new Inserts(ctx), auto: ctx.createGain(), low: filter("lowshelf", 180), mid: filter("peaking", 1400), high: filter("highshelf", 5500),
      comp: ctx.createDynamicsCompressor(), pan: ctx.createStereoPanner(), duck: ctx.createGain(), volume: ctx.createGain(), send: ctx.createGain(),
      meter: this.withMeters ? ctx.createAnalyser() : null,
    };
    strip.mid.Q.value = 0.8; strip.comp.knee.value = 10; strip.comp.attack.value = 0.006; strip.comp.release.value = 0.18;
    const order: AudioNode[] = [strip.input, strip.cut, strip.low, strip.mid, strip.high, strip.comp, strip.fx.input];
    order.reduce((a, b) => { a.connect(b); return b; });
    [strip.duck, strip.auto, strip.volume, strip.pan].reduce<AudioNode>((a, b) => { a.connect(b); return b; }, strip.fx.output);
    strip.pan.connect(this.master); strip.pan.connect(strip.send); strip.send.connect(this.reverb);
    if (strip.meter) { strip.meter.fftSize = 512; strip.pan.connect(strip.meter); }
    this.strips.set(track.id, strip);
    return strip;
  }

  /** מתזמן את כל הקליפים, כשזמן הציר from מושמע ברגע when. */
  async schedule(project: Project, sources: Map<string, Source>, when: () => number, from: () => number, isCurrent: () => boolean = () => true) {
    const items: Array<{ clip: Clip; ready: Prepared }> = [];
    for (const clip of project.clips) {
      const source = sources.get(clip.sourceId);
      if (!source || clip.muted || clipEnd(clip) <= from()) continue;
      items.push({ clip: ringOut(clip, source), ready: await prepareClip(ringOut(clip, source), source) });
    }
    if (!isCurrent()) return;
    const at = when(), start = from();
    this.stopClips(at);
    const regions = project.tracks.some((t) => t.duck > 0) ? speechRegions(project, sources) : [];
    for (const track of project.tracks) {
      const strip = this.strips.get(track.id), param = strip?.duck.gain;
      if (!strip || !param) continue;
      strip.auto.gain.cancelScheduledValues(0);
      if (track.automation.length) automate(strip.auto.gain, track.automation.map((p): Point => [p.time, p.value]), at, start); else strip.auto.gain.setValueAtTime(1, at);
      param.cancelScheduledValues(0);
      if (track.duck > 0 && regions.length) automate(param, duckPoints(regions, track.duck), at, start); else param.setValueAtTime(1, at);
    }
    for (const { clip, ready } of items) this.playClip(clip, ready, at, start);
  }

  private playClip(clip: Clip, ready: Prepared, when: number, from: number) {
    const strip = this.strips.get(clip.trackId);
    const skip = Math.max(0, from - clip.start), remaining = clipDuration(clip) - skip;
    if (!strip || remaining <= 0.001) return;
    const { ctx } = this, startAt = when + Math.max(0, clip.start - from), stopAt = startAt + remaining;
    const source = ctx.createBufferSource(), gain = ctx.createGain(), fade = ctx.createGain(), oscillators: OscillatorNode[] = [];
    source.buffer = ready.buffer; source.playbackRate.value = ready.rate; gain.gain.value = clip.gain;
    automate(fade.gain, fadePoints(clip), startAt, Math.max(from, clip.start));
    source.connect(gain); gain.connect(fade);
    const chain = buildEffectChain(ctx, clip.effects, oscillators);
    if (chain) { fade.connect(chain.input); chain.output.connect(strip.input); } else fade.connect(strip.input);
    source.start(startAt, ready.offset + skip * ready.rate);
    source.stop(stopAt + 0.005);
    const tail = effectTail(clip.effects);
    for (const osc of oscillators) { osc.start(startAt); osc.stop(stopAt + tail + 0.1); }
    const handle = {
      stop: (at?: number) => {
        this.live.delete(handle);
        for (const node of [source, ...oscillators]) { try { node.stop(at); } catch { /* כבר נעצר */ } }
        const detach = () => { fade.disconnect(); chain?.output.disconnect(); };
        if (at === undefined) detach(); else setTimeout(detach, Math.max(0, at - ctx.currentTime) * 1000 + 60);
      },
    };
    this.live.add(handle);
    source.onended = () => { if (!(ctx instanceof OfflineAudioContext)) setTimeout(() => handle.stop(), tail * 1000 + 100); };
  }

  stopClips(at?: number) { [...this.live].forEach((h) => h.stop(at)); }
  dispose() { this.stopClips(); this.fx.release(); this.strips.forEach((s) => s.fx.release()); this.master.disconnect(); this.limiter.disconnect(); this.meter.disconnect(); this.reverb.disconnect(); this.strips.forEach((s) => s.pan.disconnect()); this.strips.clear(); }
}

// ───────────── רינדור ─────────────

/** כמה זמן המיקס ממשיך להישמע אחרי הקליפ האחרון. */
export function projectTail(project: Project): number {
  const end = projectEnd(project), used = new Set(project.clips.map((c) => c.trackId));
  return Math.min(6, Math.max(0, project.tracks.some((t) => t.reverb > 0 && used.has(t.id)) ? 2 : 0, effectTail(project.master.effects), ...project.tracks.filter((t) => used.has(t.id)).map((t) => effectTail(t.effects)),
    ...project.clips.map((c) => Math.max(0, clipEnd(c) + Math.max(effectTail(c.effects), patternIdOf(c) ? 1 : 0) - end))));
}

export interface RenderOptions { range?: { start: number; end: number } | null; /** בלי עיבודי ערוץ ומאסטר, לאיחוד קליפים */ dry?: boolean; tail?: boolean }

export async function renderProject(project: Project, sources: Map<string, Source>, options: RenderOptions = {}): Promise<AudioBuffer> {
  const end = projectEnd(project), start = options.range?.start ?? 0;
  const tail = options.tail === false || options.range ? 0 : Math.max(projectTail(project), 0);
  const seconds = Math.min(options.range?.end ?? end, end) - start + tail;
  if (!(seconds > 0)) throw new Error("אין אודיו לייצוא. הוסיפו קליפים לציר הזמן.");
  if (seconds > 60 * 60) throw new Error("הפרויקט ארוך משעה. ייצאו אותו בחלקים באמצעות סימון טווח.");
  let ctx: OfflineAudioContext;
  try { ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE); }
  catch { throw new Error("אין מספיק זיכרון לייצוא באורך הזה. ייצאו טווח קצר יותר."); }
  const mixer = new Mixer(ctx, false);
  const flat: Project = options.dry
    ? { ...project, master: { volume: 1, limiter: false, effects: [] }, tracks: project.tracks.map((t) => ({ ...t, volume: 1, pan: 0, mute: false, solo: false, low: 0, mid: 0, high: 0, compress: 0, reverb: 0, duck: 0, lowCut: 0, effects: [], automation: [] })) }
    : project;
  mixer.update(flat, false);
  await mixer.schedule(flat, sources, () => 0, () => start);
  const result = await ctx.startRendering();
  // אחרי המגביל עשויות להישאר פסגות בודדות מעל 1. מורידים הכול באופן אחיד במקום לקטום.
  let peak = 0;
  const channels = channelsOf(result);
  for (const c of channels) for (let i = 0; i < c.length; i++) { const v = c[i] < 0 ? -c[i] : c[i]; if (v > peak) peak = v; }
  if (peak > 0.995) for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= 0.99 / peak;
  return result;
}
