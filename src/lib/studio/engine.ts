import { clipDuration, clipEnd, patternIdOf, projectEnd, usableDuration, PEAK_RATE, type Clip, type ClipEffectRef, type Project, type Source, type StudioTrack } from "./types";
import { activeRegions, computePeaks, dbToGain, pitchShift, timeStretch } from "./dsp";
import { LONG_SECONDS, longReader, PIECE, readPiece, releasePieces, type LongReader } from "./longAudio";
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
  releasePieces(keep);
}

export function toAudioBuffer(channels: Float32Array[], rate: number): AudioBuffer {
  const buffer = new AudioBuffer({ numberOfChannels: channels.length, length: Math.max(1, channels[0]?.length ?? 1), sampleRate: rate });
  channels.forEach((data, c) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, c));
  return buffer;
}

/** מקור ארוך מנוגן מחלקים קצרים שנטענים לפי הצורך. */
interface Stream { id: string; reader: LongReader; loaded: Map<number, AudioBuffer> }
interface Prepared { buffer?: AudioBuffer; stream?: Stream; offset: number; rate: number }
/** פענוח מלא אפשרי רק עד האורך הזה, כשהדפדפן אינו יודע לקרוא את הקובץ בחלקים. */
export const FULL_DECODE_SECONDS = 45 * 60;
const streamOf = async (source: Source): Promise<LongReader | null> => {
  if (source.duration <= LONG_SECONDS || decoded.has(source.id) || !source.blob.size) return null;
  const reader = await longReader(source.blob);
  if (!reader && source.duration > FULL_DECODE_SECONDS) throw new Error(`הדפדפן הזה אינו יודע לקרוא בחלקים את "${source.name}", והקובץ ארוך מדי לטעינה מלאה. נסו בגרסה עדכנית של Chrome או Edge, או המירו אותו ל-MP3.`);
  return reader;
};
const PROCESS_SECONDS = 15 * 60;
/** האודיו של טווח במקור, בלי לפענח את כולו כשהוא ארוך. */
export async function sourceRange(source: Source, from: number, to: number): Promise<Float32Array[]> {
  const reader = await streamOf(source);
  if (reader) return channelsOf(await reader.read(from, Math.min(reader.duration, to)));
  const buffer = await sourceBuffer(source);
  return channelsOf(buffer).map((c) => c.subarray(Math.floor(from * RATE), Math.max(Math.floor(from * RATE) + 1, Math.ceil(to * RATE))));
}
const prepared = new Map<string, Promise<AudioBuffer>>();
const needsProcessing = (clip: Clip) => clip.pitch !== 0 || (clip.keepPitch && Math.abs(clip.speed - 1) > 0.001) || hasBufferEffects(clip.effects);

/** מכין את האודיו של הקליפ. עיבוד כבד (גובה, מתיחה, היפוך) נשמר במטמון. */
export async function prepareClip(clip: Clip, source: Source): Promise<Prepared> {
  if (!needsProcessing(clip)) {
    const reader = await streamOf(source);
    return reader ? { stream: { id: source.id, reader, loaded: new Map() }, offset: clip.offset, rate: clip.speed } : { buffer: await sourceBuffer(source), offset: clip.offset, rate: clip.speed };
  }
  if (clip.length > PROCESS_SECONDS) throw new Error(`שינוי גובה, מהירות או היפוך פועלים על קטע של עד ${PROCESS_SECONDS / 60} דקות. פצלו את "${clip.name}" והחילו אותם על החלקים.`);
  const key = [source.id, clip.offset.toFixed(4), clip.length.toFixed(4), clip.speed.toFixed(3), clip.keepPitch, clip.pitch, JSON.stringify(clip.effects)].join("|");
  let promise = prepared.get(key);
  if (!promise) {
    promise = (async () => {
      await new Promise((resolve) => setTimeout(resolve));
      let channels: Float32Array[] = (await sourceRange(source, clip.offset, clip.offset + clip.length)).map((c) => c.slice());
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
function automate(param: AudioParam, points: Point[], when: number, from: number, until = Infinity) {
  param.setValueAtTime(valueAt(points, from), when);
  for (const [time, value] of points) if (time > from) { param.linearRampToValueAtTime(value, when + time - from); if (time > until) break; }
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

/** רגישות 0 עד 1: ככל שהיא גבוהה, גם דיבור חלש יותר מנמיך את המוזיקה. 0.5 הוא ברירת המחדל. */
const sensitive = (value: number) => (Math.abs(value - 0.5) < 0.01 ? {} : { scale: 4 ** (1 - 2 * value) });

/** הקטעים שבהם נשמע דיבור על ציר הזמן, לפי הפסגות של קליפי הקול. */
export function speechRegions(project: Project, sources: Map<string, Source>, sensitivity = 0.5): Array<[number, number]> {
  const solo = project.tracks.some((t) => t.solo);
  const voices = new Set(project.tracks.filter((t) => t.role === "voice" && !t.mute && (!solo || t.solo)).map((t) => t.id));
  const regions: Array<[number, number]> = [];
  for (const clip of project.clips) {
    const source = sources.get(clip.sourceId);
    if (!voices.has(clip.trackId) || clip.muted || !source) continue;
    const slice = source.peaks.subarray(Math.floor(clip.offset * PEAK_RATE), Math.ceil((clip.offset + clip.length) * PEAK_RATE));
    for (const [a, b] of activeRegions(slice, PEAK_RATE, { minGap: 0.7 * clip.speed, pad: 0.05, minLength: 0.08, ...sensitive(sensitivity) })) {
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

export function duckPoints(regions: Array<[number, number]>, amountDb: number, { attack = 0.28, release = 0.65, hold = 0.1 }: { attack?: number; release?: number; hold?: number } = {}): Point[] {
  const low = dbToGain(-Math.abs(amountDb)), points: Point[] = [[0, 1]];
  for (const [start, end] of regions) {
    const down = Math.max(points[points.length - 1][0], start - attack);
    points.push([down, valueAt(points, down)], [Math.max(down + 0.01, start), low], [end + hold, low], [end + hold + release, 1]);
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
  async schedule(project: Project, sources: Map<string, Source>, when: () => number, from: () => number, isCurrent: () => boolean = () => true, until = Infinity) {
    const items: Array<{ clip: Clip; ready: Prepared }> = [];
    for (const clip of project.clips) {
      const source = sources.get(clip.sourceId);
      if (!source || clip.muted || clipEnd(clip) <= from() || clip.start >= until) continue;
      const item = { clip: ringOut(clip, source), ready: await prepareClip(ringOut(clip, source), source) };
      if (item.ready.stream) await this.loadStream(item.clip, item.ready, from(), until);
      items.push(item);
    }
    if (!isCurrent()) return;
    const at = when(), start = from();
    this.stopClips(at);
    const heard = new Map<number, Array<[number, number]>>(), regionsFor = (t: StudioTrack) => { const s = t.duckSensitivity ?? 0.5; if (!heard.has(s)) heard.set(s, speechRegions(project, sources, s)); return heard.get(s)!; };
    for (const track of project.tracks) {
      const strip = this.strips.get(track.id), param = strip?.duck.gain;
      if (!strip || !param) continue;
      strip.auto.gain.cancelScheduledValues(0);
      if (track.automation.length) automate(strip.auto.gain, track.automation.map((p): Point => [p.time, p.value]), at, start, until); else strip.auto.gain.setValueAtTime(1, at);
      param.cancelScheduledValues(0);
      const regions = track.duck > 0 ? regionsFor(track) : [];
      if (regions.length) automate(param, duckPoints(regions, track.duck, { attack: track.duckAttack, release: track.duckRelease, hold: track.duckHold }), at, start, until); else param.setValueAtTime(1, at);
    }
    for (const { clip, ready } of items) this.playClip(clip, ready, at, start, until);
  }

  /** טוען מראש את מה שנדרש כדי להתחיל: את כל החלון בעיבוד לקובץ, או את החלק הראשון בהשמעה חיה. */
  private async loadStream(clip: Clip, ready: Prepared, from: number, until: number) {
    const { id, reader, loaded } = ready.stream!, first = ready.offset + Math.max(0, from - clip.start) * ready.rate;
    const last = Number.isFinite(until) || this.ctx instanceof OfflineAudioContext ? Math.min(clip.offset + clip.length, ready.offset + (Math.min(until, clipEnd(clip)) - clip.start) * ready.rate) : first + 0.5;
    for (let k = Math.floor(first / PIECE); k * PIECE < last && k * PIECE < reader.duration; k++) loaded.set(k, await readPiece(id, reader, k));
  }

  private playClip(clip: Clip, ready: Prepared, when: number, from: number, until: number) {
    const strip = this.strips.get(clip.trackId);
    const skip = Math.max(0, from - clip.start), remaining = clipDuration(clip) - skip;
    if (!strip || remaining <= 0.001) return;
    const { ctx } = this, startAt = Math.round((when + Math.max(0, clip.start - from)) * RATE) / RATE, stopAt = startAt + remaining;
    const nodes = new Set<AudioBufferSourceNode>(), gain = ctx.createGain(), fade = ctx.createGain(), oscillators: OscillatorNode[] = [];
    let stopped = false;
    gain.gain.value = clip.gain;
    const add = (buffer: AudioBuffer, at: number, offset: number, end: number) => {
      const node = ctx.createBufferSource(), late = Math.max(0, ctx.currentTime - at);
      if (at + late >= end) return;
      node.buffer = buffer; node.playbackRate.value = ready.rate; node.connect(gain);
      node.start(at + late, offset + late * ready.rate); node.stop(end + 0.005);
      nodes.add(node); node.onended = () => { nodes.delete(node); node.disconnect(); if (end >= stopAt - 0.01) ended(); };
    };
    automate(fade.gain, fadePoints(clip), startAt, Math.max(from, clip.start));
    gain.connect(fade);
    const chain = buildEffectChain(ctx, clip.effects, oscillators);
    if (chain) { fade.connect(chain.input); chain.output.connect(strip.input); } else fade.connect(strip.input);
    const tail = effectTail(clip.effects);
    for (const osc of oscillators) { osc.start(startAt); osc.stop(stopAt + tail + 0.1); }
    const handle = {
      stop: (at?: number) => {
        this.live.delete(handle);
        stopped = true;
        for (const node of [...nodes, ...oscillators]) { try { node.stop(at); } catch { /* כבר נעצר */ } }
        const detach = () => { fade.disconnect(); chain?.output.disconnect(); };
        if (at === undefined) detach(); else setTimeout(detach, Math.max(0, at - ctx.currentTime) * 1000 + 60);
      },
    };
    this.live.add(handle);
    const ended = () => { if (!(ctx instanceof OfflineAudioContext)) setTimeout(() => handle.stop(), tail * 1000 + 100); };
    if (ready.buffer) return add(ready.buffer, startAt, ready.offset + skip * ready.rate, stopAt);
    const { id, reader, loaded } = ready.stream!, base = Math.round((ready.offset + skip * ready.rate) * RATE) / RATE, end = base + remaining * ready.rate, offline = ctx instanceof OfflineAudioContext;
    // החלק מתחיל בדיוק היכן שהקודם נגמר. בלי חפיפה, כי הוא ממשיך את אותן דגימות.
    const place = (k: number, buffer: AudioBuffer) => { const a = Math.max(base, k * PIECE), b = Math.min(end, (k + 1) * PIECE, k * PIECE + buffer.duration), at = startAt + (a - base) / ready.rate; add(buffer, at, a - k * PIECE, Math.min(stopAt, startAt + (b - base) / ready.rate) - (b < end - 0.01 ? 0.005 : 0)); };
    if (offline) { for (const [k, buffer] of loaded) if (k * PIECE < end) place(k, buffer); return; }
    void (async () => {
      for (let k = Math.floor(base / PIECE); k * PIECE < end && k * PIECE < reader.duration; k++) {
        while (!stopped && startAt + (k * PIECE - base) / ready.rate > ctx.currentTime + 25) await new Promise((r) => setTimeout(r, 1000));
        if (stopped) return;
        const buffer = loaded.get(k) ?? await readPiece(id, reader, k); loaded.delete(k);
        if (stopped) return;
        place(k, buffer);
      }
    })().catch((error) => console.error("[VoiceMaster][studio] stream", error));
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

const flatten = (project: Project, options: RenderOptions): Project => (options.dry
  ? { ...project, master: { volume: 1, limiter: false, effects: [] }, tracks: project.tracks.map((t) => ({ ...t, volume: 1, pan: 0, mute: false, solo: false, low: 0, mid: 0, high: 0, compress: 0, reverb: 0, duck: 0, lowCut: 0, effects: [], automation: [] })) }
  : project);
/** מאיפה ועד כמה מעבדים, כולל הזנב. */
export function renderSpan(project: Project, options: RenderOptions): { start: number; seconds: number } {
  const end = projectEnd(project), start = options.range?.start ?? 0, tail = options.tail === false || options.range ? 0 : Math.max(projectTail(project), 0), seconds = Math.min(options.range?.end ?? end, end) - start + tail;
  if (!(seconds > 0)) throw new Error("אין אודיו לייצוא. הוסיפו קליפים לציר הזמן.");
  return { start, seconds };
}
/** חלון אחד מתוך פרויקט ארוך. העיבוד מתחיל כמה שניות קודם, כדי שהדהוד ומגביל יהיו כבר במצבם הנכון. */
export async function renderWindow(project: Project, sources: Map<string, Source>, options: RenderOptions, from: number, seconds: number): Promise<AudioBuffer> {
  const lead = Math.min(6, from), ctx = new OfflineAudioContext(2, Math.ceil((lead + seconds) * RATE), RATE), mixer = new Mixer(ctx, false), flat = flatten(project, options);
  mixer.update(flat, false);
  await mixer.schedule(flat, sources, () => 0, () => from - lead, () => true, from + seconds);
  const result = await ctx.startRendering(), skip = Math.round(lead * RATE);
  return skip ? toAudioBuffer(channelsOf(result).map((c) => c.subarray(skip)), RATE) : result;
}

export async function renderProject(project: Project, sources: Map<string, Source>, options: RenderOptions = {}): Promise<AudioBuffer> {
  const { start, seconds } = renderSpan(project, options);
  if (seconds > FULL_DECODE_SECONDS) throw new Error("הקטע ארוך מדי לעיבוד בבת אחת.");
  let ctx: OfflineAudioContext;
  try { ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE); }
  catch { throw new Error("אין מספיק זיכרון לייצוא באורך הזה. ייצאו טווח קצר יותר."); }
  const mixer = new Mixer(ctx, false);
  const flat = flatten(project, options);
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
