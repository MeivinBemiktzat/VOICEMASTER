import { encodeWavChannels } from "./audio/wav";
import { seeded } from "./studio/dsp";

/** אפקטי שמע שנוצרים בדפדפן. השמות זהים לעורך הקודם. */
export const SOUND_EFFECTS = ["ווש", "רוח", "עלייה", "ירידה", "רעש", "ביפ", "פעמון", "אזעקה", "מכה", "טיק", "קליק", "פעימה", "מדע בדיוני", "לייזר", "בועה", "התראה", "תוף", "צחוק אלקטרוני"];

export async function createSoundEffect(kind: string, seconds?: number): Promise<Blob> {
  const defaults: Record<string, number> = { "ביפ": 0.35, "טיק": 0.12, "קליק": 0.1, "מכה": 0.8, "תוף": 0.6, "פעימה": 1.1, "לייזר": 0.5, "בועה": 0.4, "התראה": 0.9, "רוח": 4, "פעמון": 2.5 };
  const duration = Math.max(0.1, Math.min(10, seconds || defaults[kind] || 1.6)), rate = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(rate * duration), rate), out = ctx.createGain();
  out.gain.value = 0.8; out.connect(ctx.destination);

  const noise = (shape: (t: number) => number, filterType: BiquadFilterType, from: number, to: number, q = 0.8) => {
    const random = seeded(31), buffer = ctx.createBuffer(1, Math.ceil(rate * duration), rate), data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (random() * 2 - 1) * shape(i / data.length);
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), pan = ctx.createStereoPanner();
    source.buffer = buffer; filter.type = filterType; filter.Q.value = q;
    filter.frequency.setValueAtTime(from, 0); filter.frequency.exponentialRampToValueAtTime(to, duration);
    if (kind === "ווש") { pan.pan.setValueAtTime(-0.7, 0); pan.pan.linearRampToValueAtTime(0.7, duration); }
    source.connect(filter); filter.connect(pan); pan.connect(out); source.start();
  };
  const tone = (type: OscillatorType, frequencies: Array<[number, number]>, level: number, at = 0, length = duration - at, attack = 0.004) => {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type;
    frequencies.forEach(([t, f], i) => (i ? osc.frequency.exponentialRampToValueAtTime(f, at + t) : osc.frequency.setValueAtTime(f, at + t)));
    gain.gain.setValueAtTime(0.0001, at); gain.gain.linearRampToValueAtTime(level, at + Math.min(attack, length / 3)); gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain); gain.connect(out); osc.start(at); osc.stop(at + length);
  };
  const hump = (t: number) => Math.sin(Math.PI * t) ** 1.5;

  switch (kind) {
    case "ווש": noise((t) => hump(t) * 1.4, "bandpass", 500, 5200, 1.1); break;
    case "רוח": noise((t) => (0.55 + 0.35 * Math.sin(t * 17)) * Math.min(1, t * 8, (1 - t) * 8), "lowpass", 480, 760); break;
    case "עלייה": noise((t) => t * t, "bandpass", 300, 7500, 1.4); tone("sawtooth", [[0, 110], [duration, 880]], 0.16, 0, duration, duration * 0.9); break;
    case "ירידה": noise((t) => (1 - t) ** 2, "bandpass", 6500, 180, 1.4); tone("sine", [[0, 420], [duration, 45]], 0.5); break;
    case "רעש": noise((t) => 0.4 * Math.min(1, t * 30, (1 - t) * 30), "lowpass", 8000, 7900); break;
    case "ביפ": tone("sine", [[0, 880]], 0.55); break;
    case "פעמון": tone("sine", [[0, 1046]], 0.4); tone("sine", [[0, 2093 * 1.38]], 0.16, 0, duration * 0.6); tone("sine", [[0, 1046 * 5.4]], 0.06, 0, duration * 0.3); break;
    case "אזעקה": for (let t = 0, i = 0; t < duration - 0.05; t += 0.25, i++) tone("square", [[0, i % 2 ? 800 : 560]], 0.2, t, 0.25); break;
    case "מכה": tone("sine", [[0, 150], [0.12, 42]], 0.95); noise((t) => Math.max(0, 1 - t * 14) * 0.6, "lowpass", 1800, 300); break;
    case "טיק": tone("square", [[0, 2200]], 0.25, 0, 0.03); break;
    case "קליק": tone("square", [[0, 1300]], 0.35, 0, 0.02); break;
    case "פעימה": tone("sine", [[0, 78], [0.12, 44]], 0.9, 0, 0.28); tone("sine", [[0, 70], [0.12, 40]], 0.65, 0.3, 0.3); break;
    case "מדע בדיוני": tone("sawtooth", [[0, 180], [duration * 0.5, 920], [duration, 240]], 0.2); tone("sine", [[0, 363], [duration * 0.5, 1850], [duration, 490]], 0.2); break;
    case "לייזר": tone("sawtooth", [[0, 2400], [duration, 110]], 0.35); break;
    case "בועה": tone("sine", [[0, 260], [duration * 0.7, 950]], 0.6, 0, duration, 0.02); break;
    case "התראה": tone("sine", [[0, 740]], 0.45, 0, duration * 0.5); tone("sine", [[0, 988]], 0.45, duration * 0.3, duration * 0.7); break;
    case "תוף": tone("sine", [[0, 210], [0.1, 88]], 0.8); noise((t) => Math.max(0, 1 - t * 9) * 0.35, "bandpass", 900, 500); break;
    case "צחוק אלקטרוני": for (let i = 0; i * 0.17 < duration - 0.1; i++) tone("sawtooth", [[0, 420 - i * 22], [0.1, 280 - i * 15]], 0.26, i * 0.17, 0.13); break;
    default: tone("sine", [[0, 440]], 0.5);
  }
  const result = await ctx.startRendering();
  return encodeWavChannels([result.getChannelData(0), result.getChannelData(1)], rate);
}
