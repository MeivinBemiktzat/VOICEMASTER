import { encodeWavChannels } from "./audio/wav";
import { seeded } from "./studio/dsp";

/** אפקטי שמע שנוצרים בדפדפן. השמות זהים לעורך הקודם. */
export const SOUND_EFFECTS = ["ווש", "רוח", "עלייה", "ירידה", "רעש", "ביפ", "פעמון", "אזעקה", "מכה", "טיק", "קליק", "פעימה", "מדע בדיוני", "לייזר", "בועה", "התראה", "תוף", "צחוק אלקטרוני",
  "פתיחה חגיגית", "סיום רך", "הצלחה", "שגיאה", "מעבר מהיר", "מתח עולה", "בום עמוק", "מצילה", "גלגול תופים", "פעמוני רוח", "ספירה לאחור",
  "צלצול טלפון", "חיוג", "צליל תפוס", "נקישה בדלת", "תקתוק שעון", "הקלדה", "דפדוף", "מצלמה", "מטבעות", "צעדים", "מחיאות כפיים",
  "גשם", "רעם", "גלי ים", "נחל", "מדורה", "ציפורים", "צרצרים", "רכבת", "רעש לבן", "רעש ורוד"];
/** צלילי סביבה, שמתאימים גם לרקע ארוך */
export const AMBIENT = new Set(["רוח", "גשם", "גלי ים", "נחל", "מדורה", "ציפורים", "צרצרים", "רכבת", "רעש לבן", "רעש ורוד"]);

export async function createSoundEffect(kind: string, seconds?: number): Promise<Blob> {
  const defaults: Record<string, number> = { "ביפ": 0.35, "טיק": 0.12, "קליק": 0.1, "מכה": 0.8, "תוף": 0.6, "פעימה": 1.1, "לייזר": 0.5, "בועה": 0.4, "התראה": 0.9, "רוח": 4, "פעמון": 2.5,
    "פתיחה חגיגית": 2.4, "סיום רך": 3, "הצלחה": 0.9, "שגיאה": 0.6, "מעבר מהיר": 0.6, "מתח עולה": 4, "בום עמוק": 3, "מצילה": 2.5, "גלגול תופים": 2.5, "פעמוני רוח": 4, "ספירה לאחור": 4, "צלצול טלפון": 3, "חיוג": 1.6, "צליל תפוס": 2, "נקישה בדלת": 1, "תקתוק שעון": 4, "הקלדה": 2.5, "דפדוף": 0.6, "מצלמה": 0.4, "מטבעות": 1.2, "צעדים": 3, "מחיאות כפיים": 4,
    "גשם": 8, "רעם": 5, "גלי ים": 10, "נחל": 8, "מדורה": 8, "ציפורים": 6, "צרצרים": 6, "רכבת": 8, "רעש לבן": 5, "רעש ורוד": 5 };
  const duration = Math.max(0.1, Math.min(AMBIENT.has(kind) ? 60 : 10, seconds || defaults[kind] || 1.6)), rate = 44100;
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
  /** רעש קצר ברגע מסוים, למשל נקישה, טיפה או צעד */
  const burst = (at: number, length: number, type: BiquadFilterType, freq: number, level: number, q = 1, pan = 0, attack = 0.002) => {
    if (at + length > duration) return;
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), place = ctx.createStereoPanner();
    source.buffer = grain; source.loop = true; filter.type = type; filter.frequency.value = freq; filter.Q.value = q; place.pan.value = pan;
    gain.gain.setValueAtTime(0.0001, at); gain.gain.linearRampToValueAtTime(level, at + attack); gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter); filter.connect(gain); gain.connect(place); place.connect(out); source.start(at, (at * 0.37) % 0.8); source.stop(at + length);
  };
  const dice = seeded(77), grain = ctx.createBuffer(1, rate, rate), grainData = grain.getChannelData(0);
  for (let i = 0; i < rate; i++) grainData[i] = dice() * 2 - 1;
  /** רעש מתמשך בסטריאו, עם תנועה איטית בעוצמה */
  const bed = (type: BiquadFilterType, freq: number, level: number, q = 0.6, swell?: (t: number) => number) => {
    for (const side of [-1, 1]) {
      const random = seeded(side > 0 ? 5 : 9), buffer = ctx.createBuffer(1, Math.ceil(rate * duration), rate), data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) { const t = i / rate; data[i] = (random() * 2 - 1) * level * (swell ? swell(t + side * 0.15) : 1) * Math.min(1, t * 2, (duration - t) * 2); }
      const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), pan = ctx.createStereoPanner();
      source.buffer = buffer; filter.type = type; filter.frequency.value = freq; filter.Q.value = q; pan.pan.value = side * 0.7;
      source.connect(filter); filter.connect(pan); pan.connect(out); source.start();
    }
  };
  const bell = (freq: number, at: number, level: number, length: number) => { tone("sine", [[0, freq]], level, at, length); tone("sine", [[0, freq * 2.76]], level * 0.3, at, length * 0.5); };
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
    case "פתיחה חגיגית": [523, 659, 784, 1047].forEach((f, i) => { tone("triangle", [[0, f]], 0.34, i * 0.14, duration - i * 0.14); tone("sine", [[0, f * 2]], 0.1, i * 0.14, (duration - i * 0.14) * 0.6); }); break;
    case "סיום רך": [784, 659, 523, 392].forEach((f, i) => tone("sine", [[0, f]], 0.32, i * 0.28, duration - i * 0.28, 0.03)); break;
    case "הצלחה": tone("triangle", [[0, 659]], 0.4, 0, 0.25); tone("triangle", [[0, 988]], 0.42, 0.13, duration - 0.13); break;
    case "שגיאה": tone("square", [[0, 220]], 0.2, 0, 0.18); tone("square", [[0, 165]], 0.22, 0.2, duration - 0.2); break;
    case "מעבר מהיר": noise((t) => hump(t) * 1.6, "bandpass", 1200, 9000, 0.9); break;
    case "מתח עולה": noise((t) => t ** 3 * 0.9, "bandpass", 200, 9000, 1.2); tone("sawtooth", [[0, 55], [duration, 220]], 0.2, 0, duration, duration * 0.95); tone("sawtooth", [[0, 55.6], [duration, 223]], 0.2, 0, duration, duration * 0.95); break;
    case "בום עמוק": tone("sine", [[0, 95], [0.35, 33], [duration, 26]], 1); noise((t) => Math.max(0, 1 - t * 6) ** 2, "lowpass", 900, 90); break;
    case "מצילה": noise((t) => (1 - t) ** 3 * 0.9, "highpass", 5200, 7500, 0.5); [3240, 4170, 5480].forEach((f) => tone("square", [[0, f]], 0.025, 0, duration * 0.6)); break;
    case "גלגול תופים": for (let t = 0, i = 0; t < duration - 0.12; t += 0.055, i++) { const power = 0.12 + 0.5 * (t / duration) ** 1.6; burst(t, 0.09, "bandpass", 1100, power * (i % 2 ? 0.8 : 1), 0.7); tone("sine", [[0, 190], [0.06, 130]], power * 0.6, t, 0.08); } break;
    case "פעמוני רוח": for (let i = 0; i < duration * 4; i++) { const at = dice() * (duration - 1); bell([1319, 1568, 1760, 2093, 2349, 2637][Math.floor(dice() * 6)], at, 0.05 + dice() * 0.1, 1); } break;
    case "ספירה לאחור": for (let i = 0; i + 0.6 < duration; i++) { const last = i + 1.6 >= duration; tone("sine", [[0, last ? 1320 : 880]], 0.5, i, last ? 0.55 : 0.16); } break;
    case "צלצול טלפון": for (let at = 0; at + 1 < duration + 0.01; at += 3) for (let t = 0; t < 0.96; t += 0.04) bell(t % 0.08 < 0.04 ? 1400 : 1150, at + t, 0.16, Math.min(0.12, duration - at - t)); break;
    case "חיוג": [[697, 1336], [770, 1209], [852, 1477], [697, 1209], [941, 1336], [770, 1477], [852, 1336]].forEach(([a, b], i) => { const at = i * 0.21; if (at + 0.13 < duration) for (const f of [a, b]) tone("sine", [[0, f]], 0.3, at, 0.13); }); break;
    case "צליל תפוס": for (let t = 0; t + 0.5 <= duration; t += 1) tone("sine", [[0, 425]], 0.4, t, 0.5); break;
    case "נקישה בדלת": [0, 0.2, 0.42].forEach((t) => { burst(t, 0.09, "bandpass", 420, 1.6, 1.4); tone("sine", [[0, 170], [0.05, 110]], 0.8, t, 0.1); }); break;
    case "תקתוק שעון": for (let t = 0, i = 0; t < duration - 0.05; t += 0.5, i++) burst(t, 0.035, "bandpass", i % 2 ? 2300 : 3100, 1.3, 5); break;
    case "הקלדה": for (let t = 0.02; t < duration - 0.05; t += 0.07 + dice() * 0.13) { burst(t, 0.03, "bandpass", 1900 + dice() * 1600, 0.6 + dice() * 0.5, 2, dice() * 0.4 - 0.2); burst(t + 0.01, 0.04, "lowpass", 420, 0.5); } break;
    case "דפדוף": noise((t) => hump(t) ** 0.7 * (0.35 + 0.4 * Math.abs(Math.sin(t * 60))), "bandpass", 2400, 6500, 0.7); break;
    case "מצלמה": burst(0, 0.05, "bandpass", 3200, 1.4, 1.5); burst(0.12, 0.08, "bandpass", 1900, 1.2, 1.2); break;
    case "מטבעות": for (let i = 0; i < 9; i++) { const at = i * 0.085 + dice() * 0.05; if (at + 0.3 < duration) bell(2700 + dice() * 1900, at, 0.16, 0.28); } break;
    case "צעדים": for (let t = 0.05, i = 0; t < duration - 0.2; t += 0.55, i++) { burst(t, 0.1, "lowpass", 420, 1.8, 0.8, i % 2 ? 0.2 : -0.2); burst(t + 0.07, 0.07, "bandpass", 1600, 0.35, 0.8, i % 2 ? 0.2 : -0.2); } break;
    case "מחיאות כפיים": for (let i = 0; i < duration * 55; i++) { const at = dice() * (duration - 0.06), power = Math.min(1, at * 2.5, (duration - at) * 0.9); burst(at, 0.03 + dice() * 0.02, "bandpass", 900 + dice() * 1500, 0.55 * power, 1.1, dice() * 1.6 - 0.8); } break;
    case "גשם": bed("highpass", 1400, 0.16); bed("bandpass", 500, 0.09); for (let i = 0; i < duration * 26; i++) burst(dice() * (duration - 0.05), 0.012 + dice() * 0.02, "bandpass", 2200 + dice() * 4200, 0.25 + dice() * 0.3, 5, dice() * 1.8 - 0.9); break;
    case "רעם": noise((t) => (Math.max(0, 1 - t * 1.05) ** 1.6) * (0.55 + 0.45 * Math.sin(t * 29) * Math.sin(t * 11)) * Math.min(1, t * 26) * 2.4, "lowpass", 420, 70, 0.6); burst(0.05, 0.4, "bandpass", 900, 0.6, 0.5); break;
    case "גלי ים": bed("lowpass", 900, 0.6, 0.4, (t) => 0.22 + 0.78 * Math.max(0, Math.sin((t * Math.PI) / 5)) ** 2); bed("highpass", 3200, 0.1, 0.4, (t) => Math.max(0, Math.sin(((t - 0.6) * Math.PI) / 5)) ** 4); break;
    case "נחל": bed("bandpass", 1300, 0.22, 0.5); for (let i = 0; i < duration * 15; i++) { const at = dice() * (duration - 0.12), f = 420 + dice() * 900; tone("sine", [[0, f], [0.07, f * 1.6]], 0.05 + dice() * 0.05, at, 0.09, 0.012); } break;
    case "מדורה": bed("lowpass", 480, 0.34, 0.5, (t) => 0.7 + 0.3 * Math.sin(t * 5.3) * Math.sin(t * 2.1)); for (let i = 0; i < duration * 13; i++) burst(dice() * (duration - 0.05), 0.006 + dice() * 0.02, "bandpass", 1500 + dice() * 3800, 0.4 + dice() * 1.1, 1.5, dice() * 1.2 - 0.6); break;
    case "ציפורים": bed("lowpass", 700, 0.02); for (let t = 0.2; t < duration - 0.7; t += 0.45 + dice() * 0.8) { const f = 2500 + dice() * 1800, count = 2 + Math.floor(dice() * 4); for (let n = 0; n < count; n++) tone("sine", [[0, f], [0.045, f * 1.35], [0.09, f * 0.92]], 0.14, t + n * 0.115, 0.1, 0.015); } break;
    case "צרצרים": for (let t = 0; t < duration - 0.25; t += 0.52) for (let n = 0; n < 5; n++) { tone("sine", [[0, 4300]], 0.08, t + n * 0.038, 0.03, 0.008); if (n < 4) tone("sine", [[0, 4720]], 0.045, t + 0.27 + n * 0.038, 0.03, 0.008); } break;
    case "רכבת": bed("lowpass", 260, 0.75, 0.5); for (let t = 0.1; t < duration - 0.4; t += 0.86) [0, 0.13].forEach((d) => { burst(t + d, 0.09, "bandpass", 620, 1, 1.2); tone("sine", [[0, 120], [0.06, 70]], 0.5, t + d, 0.1); }); break;
    case "רעש לבן": bed("lowpass", 18000, 0.22); break;
    case "רעש ורוד": bed("lowpass", 700, 0.5, 0.3); bed("lowpass", 6000, 0.08, 0.3); break;
    default: tone("sine", [[0, 440]], 0.5);
  }
  const result = await ctx.startRendering();
  return encodeWavChannels([result.getChannelData(0), result.getChannelData(1)], rate);
}
