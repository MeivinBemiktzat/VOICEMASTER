import type { Channel, Pattern, Project, Source, SynthParams } from "./types";
import { patternSeconds, patternSteps } from "./types";
import { distortionCurve, impulse } from "./effects";
import { seeded } from "./dsp";

type Wave = [type: OscillatorType, ratio: number, level: number];
export interface Preset { id: string; label: string; group: string; root: number; drum?: string; waves?: Wave[]; level?: number; volume?: number; params?: Partial<SynthParams> }

export const DEFAULT_PARAMS: SynthParams = { cutoff: 9000, resonance: 0.7, attack: 0.005, decay: 0.4, sustain: 0.6, release: 0.25, tune: 0, vibrato: 0, drive: 0, reverb: 0.1, delay: 0 };
const drum = (id: string, label: string, root = 60, volume = 0.8): Preset => ({ id, label, group: "תופים וכלי הקשה", root, drum: id, volume, params: { reverb: 0.04 } });
const synth = (id: string, label: string, group: string, root: number, level: number, waves: Wave[], params: Partial<SynthParams>): Preset => ({ id, label, group, root, level, waves, params });

export const PRESETS: Preset[] = [
  drum("kick", "תוף בס"), drum("snare", "סנר"), drum("clap", "מחיאת כף"), drum("hat", "מצילה סגורה", 60, 0.7), drum("openhat", "מצילה פתוחה", 60, 0.6), drum("tom", "טום"),
  drum("rim", "הקשת שפה", 60, 0.7), drum("shaker", "שייקר", 60, 0.6), drum("tambourine", "תוף מרים", 60, 0.6), drum("woodblock", "קוביית עץ", 60, 0.7), drum("crash", "מצילה מתנגשת", 60, 0.6),
  synth("piano", "פסנתר", "קלידים", 60, 0.2, [["triangle", 1, 1], ["sine", 2, 0.35], ["sine", 3, 0.12]], { cutoff: 4200, decay: 1.4, sustain: 0.12, release: 0.35, reverb: 0.2 }),
  synth("epiano", "פסנתר חשמלי", "קלידים", 60, 0.2, [["sine", 1, 1], ["sine", 4, 0.16], ["triangle", 1, 0.25]], { cutoff: 3200, decay: 1.8, sustain: 0.2, release: 0.4, vibrato: 0.15, reverb: 0.2 }),
  synth("organ", "אורגן", "קלידים", 60, 0.11, [["sine", 1, 1], ["sine", 2, 0.6], ["sine", 3, 0.35], ["sine", 4, 0.2]], { cutoff: 7000, attack: 0.02, decay: 0.1, sustain: 1, release: 0.08, reverb: 0.25 }),
  synth("bell", "פעמונים", "קלידים", 72, 0.13, [["sine", 1, 1], ["sine", 2.76, 0.35], ["sine", 5.4, 0.12]], { cutoff: 12000, attack: 0.002, decay: 1.6, sustain: 0, release: 1.2, reverb: 0.45 }),
  synth("musicbox", "תיבת נגינה", "קלידים", 72, 0.16, [["sine", 1, 1], ["sine", 4, 0.3]], { cutoff: 11000, attack: 0.001, decay: 0.7, sustain: 0, release: 0.5, reverb: 0.35 }),
  synth("strings", "כלי קשת", "תזמורת", 60, 0.09, [["sawtooth", 0.997, 0.5], ["sawtooth", 1.003, 0.5]], { cutoff: 2200, attack: 0.25, decay: 0.3, sustain: 0.9, release: 0.6, vibrato: 0.2, reverb: 0.4 }),
  synth("flute", "חליל", "תזמורת", 72, 0.16, [["sine", 1, 1], ["triangle", 2, 0.14]], { cutoff: 3200, attack: 0.07, decay: 0.2, sustain: 0.9, release: 0.2, vibrato: 0.35, reverb: 0.35 }),
  synth("brass", "כלי נשיפה", "תזמורת", 60, 0.1, [["sawtooth", 1, 0.8], ["square", 1, 0.15]], { cutoff: 2600, attack: 0.05, decay: 0.25, sustain: 0.8, release: 0.18, reverb: 0.25 }),
  synth("guitar", "גיטרה", "תזמורת", 55, 0.16, [["triangle", 1, 1], ["sawtooth", 1, 0.16], ["sine", 2, 0.25]], { cutoff: 3000, decay: 0.8, sustain: 0.05, release: 0.18, reverb: 0.15 }),
  synth("pluck", "פריטה", "סינתיסייזר", 60, 0.14, [["sawtooth", 1, 0.7], ["square", 1.005, 0.3]], { cutoff: 3500, decay: 0.28, sustain: 0, release: 0.2, delay: 0.2, reverb: 0.2 }),
  synth("lead", "סינת׳ מוביל", "סינתיסייזר", 72, 0.09, [["sawtooth", 1, 0.6], ["square", 0.5, 0.3], ["sawtooth", 1.007, 0.4]], { cutoff: 4500, resonance: 2, attack: 0.01, sustain: 0.7, release: 0.18, vibrato: 0.15, delay: 0.15 }),
  synth("pad", "משטח אוויר", "סינתיסייזר", 60, 0.08, [["sawtooth", 0.995, 0.45], ["sawtooth", 1.005, 0.45], ["sine", 0.5, 0.5]], { cutoff: 1500, attack: 0.6, decay: 0.5, sustain: 0.9, release: 1.2, reverb: 0.6 }),
  synth("bass", "בס", "בסים", 36, 0.3, [["sine", 1, 1], ["triangle", 2, 0.22]], { cutoff: 900, attack: 0.01, decay: 0.6, sustain: 0.6, release: 0.12, reverb: 0 }),
  synth("subbass", "בס עמוק", "בסים", 36, 0.36, [["sine", 1, 1]], { cutoff: 500, attack: 0.01, decay: 0.3, sustain: 0.9, release: 0.15, reverb: 0 }),
  synth("synthbass", "בס סינתטי", "בסים", 36, 0.18, [["sawtooth", 1, 0.8], ["square", 0.5, 0.4]], { cutoff: 1100, resonance: 4, decay: 0.3, sustain: 0.4, release: 0.1, reverb: 0 }),
];
const SAMPLE: Preset = { id: "sample", label: "קובץ שלי", group: "דגימות", root: 60, params: { decay: 0.1, sustain: 1, release: 0.05, reverb: 0, cutoff: 18000 } };
export const presetDef = (id: string): Preset => PRESETS.find((p) => p.id === id) ?? (id === "sample" ? SAMPLE : PRESETS[11]);
export const paramsOf = (channel: Pick<Channel, "preset" | "params">): SynthParams => ({ ...DEFAULT_PARAMS, ...presetDef(channel.preset).params, ...channel.params });
export const isDrum = (channel: Pick<Channel, "preset">) => !!presetDef(channel.preset).drum;

const noises = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(ctx: BaseAudioContext) {
  let buffer = noises.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0), random = seeded(77);
    for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
    noises.set(ctx, buffer);
  }
  return buffer;
}

function playDrum(ctx: BaseAudioContext, kind: string, p: SynthParams, tune: number, level: number, at: number, out: AudioNode): AudioScheduledSourceNode[] {
  const nodes: AudioScheduledSourceNode[] = [], stretch = Math.max(0.2, p.decay / DEFAULT_PARAMS.decay);
  const tone = (from: number, to: number, slide: number, length: number, amp: number, type: OscillatorType = "sine", delay = 0) => {
    const osc = ctx.createOscillator(), gain = ctx.createGain(), t = at + delay, end = t + length * stretch;
    osc.type = type; osc.frequency.setValueAtTime(from * tune, t); osc.frequency.exponentialRampToValueAtTime(to * tune, t + slide);
    gain.gain.setValueAtTime(amp * level, t); gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain); gain.connect(out); osc.start(t); osc.stop(end); nodes.push(osc);
  };
  const noise = (type: BiquadFilterType, freq: number, length: number, amp: number, delay = 0, q = 0.7, attack = 0) => {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), t = at + delay, end = t + length * stretch;
    source.buffer = noiseBuffer(ctx); source.loop = true; filter.type = type; filter.frequency.value = Math.min(16000, freq * tune); filter.Q.value = q;
    if (attack) { gain.gain.setValueAtTime(0.0001, t); gain.gain.linearRampToValueAtTime(amp * level, t + attack); } else gain.gain.setValueAtTime(amp * level, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    source.connect(filter); filter.connect(gain); gain.connect(out); source.start(t, (freq % 97) / 97); source.stop(end); nodes.push(source);
  };
  switch (kind) {
    case "kick": tone(150, 45, 0.1, 0.42, 0.95); noise("lowpass", 3000, 0.012, 0.35); break;
    case "snare": tone(230, 170, 0.05, 0.14, 0.45, "triangle"); noise("highpass", 1500, 0.2, 0.5); break;
    case "clap": for (const d of [0, 0.012, 0.024]) noise("bandpass", 1500, 0.02, 0.6, d, 1.2); noise("bandpass", 1400, 0.17, 0.6, 0.034, 1); break;
    case "hat": noise("highpass", 8000, 0.05, 0.4); break;
    case "openhat": noise("highpass", 7000, 0.36, 0.36); break;
    case "tom": tone(190, 85, 0.16, 0.38, 0.8); noise("lowpass", 900, 0.03, 0.25); break;
    case "rim": tone(1700, 1600, 0.01, 0.04, 0.5, "triangle"); noise("bandpass", 2600, 0.025, 0.4, 0, 2); break;
    case "shaker": noise("bandpass", 6500, 0.09, 0.45, 0, 1.2, 0.025); break;
    case "tambourine": noise("bandpass", 9000, 0.16, 0.45, 0, 2.5); noise("highpass", 9500, 0.05, 0.3); break;
    case "woodblock": tone(880, 800, 0.02, 0.09, 0.6, "sine"); break;
    default: noise("highpass", 4200, 1.3, 0.42); noise("bandpass", 7000, 0.7, 0.25, 0, 0.8);
  }
  return nodes;
}

/** מנגן תו אחד. משמש גם בעיבוד לא מקוון וגם בנגינה חיה. */
export function playNote(ctx: BaseAudioContext, channel: Channel, key: number, velocity: number, at: number, duration: number, out: AudioNode, sample?: AudioBuffer): AudioScheduledSourceNode[] {
  const def = presetDef(channel.preset), p = paramsOf(channel), level = velocity ** 1.4, shift = 2 ** (p.tune / 12);
  if (def.drum) return playDrum(ctx, def.drum, p, shift * 2 ** ((key - def.root) / 12), level, at, out);
  const filter = ctx.createBiquadFilter(), gain = ctx.createGain(), nodes: AudioScheduledSourceNode[] = [];
  filter.type = "lowpass"; filter.frequency.value = Math.min(18000, p.cutoff * (0.6 + 0.5 * velocity)); filter.Q.value = p.resonance;
  const peak = (def.level ?? 0.8) * level, hold = Math.max(0.03, duration), attack = Math.min(p.attack, hold * 0.9), end = at + hold, stop = end + p.release + 0.02;
  // רמת העוצמה ברגע השחרור מחושבת מראש, כדי שהשחרור יתחיל ממנה גם באמצע הדעיכה.
  const sustain = Math.max(0.0001, peak * p.sustain), tau = Math.max(0.01, p.decay / 3), atEnd = Math.max(0.0001, sustain + (peak - sustain) * Math.exp(-(hold - attack) / tau));
  gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(peak, at + attack);
  gain.gain.setTargetAtTime(sustain, at + attack, tau);
  gain.gain.cancelScheduledValues(end); gain.gain.setValueAtTime(atEnd, end); gain.gain.exponentialRampToValueAtTime(0.0001, stop);
  filter.connect(gain); gain.connect(out);
  const detunes: AudioParam[] = [];
  if (channel.preset === "sample") {
    if (!sample) return [];
    const source = ctx.createBufferSource();
    source.buffer = sample; source.playbackRate.value = shift * 2 ** ((key - channel.root) / 12);
    source.connect(filter); source.start(at); source.stop(stop); nodes.push(source); detunes.push(source.detune);
  } else {
    const freq = 440 * 2 ** ((key - 69) / 12) * shift;
    for (const [type, ratio, amount] of def.waves!) {
      const osc = ctx.createOscillator(), mix = ctx.createGain();
      osc.type = type; osc.frequency.value = Math.min(18000, freq * ratio); mix.gain.value = amount;
      osc.connect(mix); mix.connect(filter); osc.start(at); osc.stop(stop); nodes.push(osc); detunes.push(osc.detune);
    }
  }
  if (p.vibrato > 0) {
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.frequency.value = 5.2; depth.gain.setValueAtTime(0, at); depth.gain.linearRampToValueAtTime(p.vibrato * 40, at + 0.35);
    lfo.connect(depth); detunes.forEach((d) => depth.connect(d)); lfo.start(at); lfo.stop(stop); nodes.push(lfo);
  }
  return nodes;
}

/** פס הערוץ של הכלי: עיוות, עוצמה, איזון, הד והדהוד. */
export function channelBus(ctx: BaseAudioContext, channel: Channel, out: AudioNode, reverb: AudioNode, beat: number): GainNode {
  const input = ctx.createGain(), volume = ctx.createGain(), pan = ctx.createStereoPanner(), p = paramsOf(channel);
  volume.gain.value = channel.volume; pan.pan.value = channel.pan;
  if (p.drive > 0) { const shaper = ctx.createWaveShaper(); shaper.curve = distortionCurve(p.drive * 0.5); shaper.oversample = "2x"; input.connect(shaper); shaper.connect(volume); }
  else input.connect(volume);
  volume.connect(pan); pan.connect(out);
  if (p.reverb > 0) { const send = ctx.createGain(); send.gain.value = p.reverb; pan.connect(send); send.connect(reverb); }
  if (p.delay > 0) {
    const delay = ctx.createDelay(2), back = ctx.createGain(), wet = ctx.createGain();
    delay.delayTime.value = Math.min(1.9, beat * 0.75); back.gain.value = 0.35; wet.gain.value = p.delay;
    pan.connect(delay); delay.connect(back); back.connect(delay); delay.connect(wet); wet.connect(out);
  }
  return input;
}

export const PATTERN_TAIL = 1.5;
export async function renderPattern(pattern: Pattern, tempo: Pick<Project, "bpm" | "beats">, sample: (id: string) => Promise<AudioBuffer | undefined>): Promise<AudioBuffer> {
  const rate = 44100, ctx = new OfflineAudioContext(2, Math.ceil((patternSeconds(pattern, tempo) + PATTERN_TAIL) * rate), rate);
  const beat = 60 / tempo.bpm, step = beat / 4, limit = patternSteps(pattern, tempo.beats), out = ctx.createGain(), reverb = ctx.createConvolver();
  reverb.buffer = impulse(ctx, 1.6); reverb.connect(out); out.connect(ctx.destination);
  for (const channel of pattern.channels) {
    if (channel.mute || !channel.notes.length) continue;
    const buffer = channel.sampleId ? await sample(channel.sampleId) : undefined, bus = channelBus(ctx, channel, out, reverb, beat);
    for (const n of channel.notes) {
      if (n.step >= limit) continue;
      // סווינג: הצעדים האי-זוגיים מתעכבים מעט.
      const swing = Math.floor(n.step) % 2 === 1 ? pattern.swing * 0.5 * step : 0;
      playNote(ctx, channel, n.key, n.velocity, n.step * step + swing, Math.min(n.length, limit - n.step) * step, bus, buffer);
    }
  }
  return ctx.startRendering();
}
export type SampleLookup = (id: string) => Source | undefined;
