import { permit } from "./permit";
import { ApiCallError, type RequestOptions } from "./geminiClient";
import { geminiJsonCall, lyriaMusicCall } from "./gemini";
import { elevenMusic } from "./elevenlabs";
import { encodeWavChannels } from "./audio/wav";
import { impulse } from "./studio/effects";
import { seeded } from "./studio/dsp";

export type MusicNote={instrument:string;note:number;start:number;duration:number;velocity:number};
export type MusicPlan={tempo:number;length:number;notes:MusicNote[]};
export const INSTRUMENTS: Array<{ id: string; label: string }> = [
  { id: "piano", label: "פסנתר" }, { id: "bass", label: "בס" }, { id: "strings", label: "כלי קשת" }, { id: "synth", label: "סינתיסייזר" },
  { id: "flute", label: "חליל" }, { id: "guitar", label: "גיטרה" }, { id: "drum", label: "תופים" }, { id: "bell", label: "פעמונים" },
];
const instrumentIds = INSTRUMENTS.map((i) => i.id);
export const MAX_MUSIC_SECONDS = 600;
const freq=(m:number)=>440*Math.pow(2,(m-69)/12);
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function planToMidi(plan:MusicPlan){
 const ppq=480,tempo=Math.max(50,Math.min(180,Number(plan.tempo)||90));
 const micros=Math.round(60000000/tempo);
 const instrumentPrograms:Record<string,number>={piano:0,bass:33,strings:48,synth:81,flute:73,guitar:24,drum:0,bell:10};
 const channelFor:Record<string,number>={};let nextChannel=0;
 const events:{tick:number;order:number;bytes:number[]}[]=[];
 events.push({tick:0,order:0,bytes:[0xff,0x51,3,(micros>>16)&255,(micros>>8)&255,micros&255]});
 events.push({tick:0,order:1,bytes:[0xff,0x58,4,4,2,24,8]});
 const valid=(plan.notes||[]).filter(n=>Number.isFinite(n.note)&&Number.isFinite(n.start)&&Number.isFinite(n.duration)&&n.duration>0);
 for(const n of valid){
   let ch:number;
   if(n.instrument==="drum")ch=9;
   else {if(channelFor[n.instrument]===undefined){if(nextChannel===9)nextChannel++;channelFor[n.instrument]=nextChannel++;}ch=channelFor[n.instrument];}
   const program=instrumentPrograms[n.instrument]??0;
   if(n.instrument!=="drum"&&!events.some(e=>e.tick===0&&e.order===2&&e.bytes[0]===(0xc0|ch)))events.push({tick:0,order:2,bytes:[0xc0|ch,program]});
   const startTick=Math.max(0,Math.round(Math.max(0,n.start)*tempo/60*ppq));
   const endTick=startTick+Math.max(1,Math.round(n.duration*tempo/60*ppq));
   const note=Math.max(0,Math.min(127,Math.round(n.note))),velocity=Math.max(1,Math.min(127,Math.round(n.velocity||45)));
   events.push({tick:startTick,order:3,bytes:[0x90|ch,note,velocity]});
   events.push({tick:endTick,order:0,bytes:[0x80|ch,note,0]});
 }
 events.sort((a,b)=>a.tick-b.tick||a.order-b.order);
 const vlq=(value:number)=>{let n=Math.max(0,Math.floor(value));const out=[n&127];while((n=Math.floor(n/128))>0)out.unshift((n&127)|128);return out;};
 const track:number[]=[];let lastTick=0;
 for(const event of events){track.push(...vlq(event.tick-lastTick),...event.bytes);lastTick=event.tick;}
 track.push(0,0xff,0x2f,0);
 const length=track.length;
 const bytes=[77,84,104,100,0,0,0,6,0,0,0,1,(ppq>>8)&255,ppq&255,77,84,114,107,(length>>>24)&255,(length>>>16)&255,(length>>>8)&255,length&255,...track];
 return new Blob([new Uint8Array(bytes)],{type:"audio/midi"});
}

/** מנקה תכנית שהגיעה ממודל שפה: ערכים חסרים או חריגים מתוקנים ולא מפילים את ההפקה. */
export function cleanPlan(raw: Partial<MusicPlan> | null | undefined): MusicPlan {
  const notes = (Array.isArray(raw?.notes) ? raw.notes : []).map((n: any): MusicNote => ({
    instrument: instrumentIds.includes(n?.instrument) ? n.instrument : "piano",
    note: Math.round(clamp(Number(n?.note), 24, 108)), start: Math.max(0, Number(n?.start)),
    duration: clamp(Number(n?.duration), 0.05, 12), velocity: Math.round(clamp(Number(n?.velocity) || 45, 1, 127)),
  })).filter((n) => Number.isFinite(n.note) && Number.isFinite(n.start) && Number.isFinite(n.duration) && n.start < MAX_MUSIC_SECONDS).slice(0, 600);
  if (!notes.length) throw new ApiCallError("Empty music plan", "המודל לא החזיר תווים מוזיקליים. נסו שוב או בחרו מצב רוח מוכן.", undefined, "output");
  return { tempo: clamp(Number(raw?.tempo) || 90, 50, 180), length: clamp(Number(raw?.length) || 30, 4, MAX_MUSIC_SECONDS), notes };
}

/** מאריך או מקצר תכנית לאורך המבוקש, בחזרות שמתחילות על גבול תיבה. */
export function fitPlan(plan: MusicPlan, seconds: number): MusicPlan {
  const target = clamp(seconds, 4, MAX_MUSIC_SECONDS), bar = (60 / plan.tempo) * 4;
  const end = plan.notes.reduce((max, n) => Math.max(max, n.start + n.duration), 0);
  const cycle = Math.max(bar, Math.round(Math.max(end, Math.min(plan.length, end + bar)) / bar) * bar), notes: MusicNote[] = [];
  for (let shift = 0; shift < target; shift += cycle) for (const n of plan.notes) {
    const start = n.start + shift;
    if (n.start < cycle && start < target - 0.1) notes.push({ ...n, start, duration: Math.min(n.duration, target - start) });
  }
  return { tempo: plan.tempo, length: target, notes };
}

// ───────────── הלחנה מקומית ─────────────

interface Mood { id: string; label: string; tempo: number; root: number; minor?: boolean; chords: number[]; style: "pads" | "arpeggio" | "pulse" | "strum"; drums?: boolean; melody?: "bell" | "flute" | "piano"; energy: number }
/** מצבי רוח מוכנים. נוצרים בדפדפן, בלי מפתח ובלי מכסה. */
export const MOODS: Mood[] = [
  { id: "calm", label: "רגוע", tempo: 68, root: 48, chords: [0, 5, 3, 4], style: "pads", melody: "piano", energy: 0.45 },
  { id: "warm", label: "חם ומרגש", tempo: 74, root: 45, chords: [0, 3, 5, 4], style: "arpeggio", melody: "flute", energy: 0.55 },
  { id: "corporate", label: "עסקי ומקצועי", tempo: 104, root: 48, chords: [0, 4, 5, 3], style: "pulse", drums: true, energy: 0.6 },
  { id: "uplifting", label: "מעורר השראה", tempo: 112, root: 50, chords: [5, 3, 0, 4], style: "arpeggio", drums: true, melody: "bell", energy: 0.75 },
  { id: "acoustic", label: "אקוסטי קליל", tempo: 96, root: 43, chords: [0, 3, 0, 4], style: "strum", drums: true, energy: 0.55 },
  { id: "serious", label: "רציני", tempo: 72, root: 45, minor: true, chords: [0, 5, 3, 4], style: "pads", energy: 0.5 },
  { id: "tension", label: "מתח", tempo: 90, root: 40, minor: true, chords: [0, 0, 5, 1], style: "pulse", energy: 0.65 },
  { id: "story", label: "סיפורי", tempo: 80, root: 47, minor: true, chords: [0, 3, 6, 4], style: "arpeggio", melody: "flute", energy: 0.5 },
];
const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10];

export function composeMood(id: string, seconds: number, seed = 1): MusicPlan {
  const mood = MOODS.find((m) => m.id === id) ?? MOODS[0], random = seeded(seed * 7919 + mood.tempo), scale = mood.minor ? MINOR : MAJOR;
  const beat = 60 / mood.tempo, bar = beat * 4, length = clamp(seconds, 8, MAX_MUSIC_SECONDS), bars = Math.ceil(length / bar), notes: MusicNote[] = [];
  const pitch = (degree: number, octave = 0) => mood.root + scale[((degree % 7) + 7) % 7] + 12 * (Math.floor(degree / 7) + octave);
  const add = (instrument: string, note: number, start: number, duration: number, velocity: number) => {
    if (start < length - 0.15) notes.push({ instrument, note, start: Math.max(0, start), duration: Math.min(duration, length - start), velocity: Math.round(clamp(velocity * (0.92 + random() * 0.16), 5, 110)) });
  };
  let last = 4;
  for (let b = 0; b < bars; b++) {
    const at = b * bar, chord = mood.chords[b % mood.chords.length], tones = [chord, chord + 2, chord + 4], e = mood.energy;
    const section = Math.floor(b / 8), full = b >= 4 && b < bars - 2;
    add("bass", pitch(chord, -1), at, bar * 0.95, 48 * e + 18);
    if (mood.style !== "strum") for (const t of tones) add("strings", pitch(t, 0), at, bar * 1.05, 34 * e + 14);
    if (mood.style === "arpeggio") for (let i = 0; i < 8; i++) add("piano", pitch(tones[[0, 1, 2, 1, 0, 2, 1, 2][i]] + (i === 5 ? 7 : 0), 1), at + (i * beat) / 2, beat * 0.9, (i % 4 ? 34 : 46) * e + 14);
    if (mood.style === "pulse") for (let i = 0; i < 8; i++) add(mood.minor ? "synth" : "guitar", pitch(i % 4 === 3 ? tones[2] : tones[0], 1), at + (i * beat) / 2, beat * 0.4, (i % 2 ? 30 : 42) * e + 14);
    if (mood.style === "pads" && b % 2 === 0) for (const [i, t] of tones.entries()) add("piano", pitch(t, 1), at + i * beat * 0.5, beat * 3, 34 * e + 14);
    if (mood.style === "strum") for (const [i, off] of [0, 1.5, 2, 3, 3.5].entries()) for (const [j, t] of [...tones, chord + 7].entries()) add("guitar", pitch(t, 1), at + off * beat + (i % 2 ? 3 - j : j) * 0.014, beat * 0.8, (i % 2 ? 34 : 46) * e + 12);
    if (mood.drums && full) {
      for (const k of [0, 2, 2.5]) if (k !== 2.5 || section % 2) add("drum", 36, at + k * beat, 0.3, 62 * e + 10);
      for (const k of [1, 3]) add("drum", 38, at + k * beat, 0.2, 38 * e + 8);
      for (let i = 0; i < 8; i++) add("drum", 42, at + (i * beat) / 2, 0.06, (i % 2 ? 18 : 28) * e + 6);
    }
    // מלודיה דלילה, כדי להשאיר מקום לקריינות.
    if (mood.melody && full && section % 2 === 0) for (const k of [0, 2]) if (random() < 0.62) {
      last = clamp(last + Math.round(random() * 4 - 2), 0, 9);
      const target = tones.map((t) => t % 7 + (last > 6 ? 7 : 0)).sort((x, y) => Math.abs(x - last) - Math.abs(y - last))[0];
      add(mood.melody, pitch(target, 2), at + k * beat, beat * 1.8, 30 * e + 12);
    }
  }
  return { tempo: mood.tempo, length, notes };
}

export async function composeWithGemini(brief: string, seconds: number, opts: RequestOptions): Promise<MusicPlan> {
  const loop = Math.min(48, Math.max(8, seconds));
  const plan = await geminiJsonCall<Partial<MusicPlan>>(
    `אתה מלחין מוזיקת רקע אינסטרומנטלית לקריינות. החזר JSON בלבד בפורמט {"tempo":90,"length":${Math.round(loop)},"notes":[{"instrument":"piano","note":60,"start":0,"duration":1,"velocity":45}]}. `
    + `start ו-duration בשניות, note הוא מספר MIDI. הכלים המותרים: ${instrumentIds.join(", ")}. בכלי drum: תו 36 הוא תוף בס, 38 סנר, 42 מצילה. `
    + `כתוב 120 עד 260 תווים שממלאים את כל האורך: מהלך אקורדים ברור, קו בס, ליווי, ומעט מלודיה שלא תפריע לדיבור. התחל והסיים על גבול תיבה כדי שהקטע יחזור בלולאה חלקה. תיאור: ${brief}`, opts);
  return fitPlan(cleanPlan(plan), seconds);
}

export type MusicEngine = "mood" | "gemini" | "lyria" | "eleven";
export interface MusicRequest { engine: MusicEngine; brief: string; mood: string; seconds: number; seed?: number }
export interface MusicResult { blob: Blob; plan: MusicPlan | null; name: string }

export async function createMusic(request: MusicRequest, opts: RequestOptions): Promise<MusicResult> {
  await permit("music");
  const seconds = clamp(request.seconds || 30, 8, MAX_MUSIC_SECONDS);
  if (request.engine === "lyria") return { blob: await lyriaMusicCall(request.brief, seconds, opts), plan: null, name: request.brief.slice(0, 40) || "מוזיקת Lyria" };
  if (request.engine === "eleven") return { blob: await elevenMusic(request.brief, seconds, opts), plan: null, name: request.brief.slice(0, 40) || "מוזיקת ElevenLabs" };
  const mood = MOODS.find((m) => m.id === request.mood) ?? MOODS[0];
  const plan = request.engine === "gemini" ? await composeWithGemini(request.brief, seconds, opts) : composeMood(mood.id, seconds, request.seed ?? Math.floor(Math.random() * 1e6));
  return { blob: await renderMusic(plan), plan, name: request.engine === "gemini" ? request.brief.slice(0, 40) || "מוזיקת רקע" : `מוזיקה: ${mood.label}` };
}

// ───────────── סינתזה ─────────────

type Profile = { waves: Array<[OscillatorType, number, number]>; level: number; filter: number; attack: number; release: number; decay: number; pan: number; send: number };
const PROFILES: Record<string, Profile> = {
  piano: { waves: [["triangle", 1, 1], ["sine", 2, 0.35], ["sine", 3, 0.12]], level: 0.17, filter: 3600, attack: 0.006, release: 0.35, decay: 1.6, pan: -0.15, send: 0.3 },
  bass: { waves: [["sine", 1, 1], ["triangle", 2, 0.22]], level: 0.24, filter: 620, attack: 0.02, release: 0.15, decay: 6, pan: 0, send: 0.04 },
  strings: { waves: [["sawtooth", 0.997, 0.5], ["sawtooth", 1.003, 0.5]], level: 0.06, filter: 1500, attack: 0.35, release: 0.6, decay: 0, pan: 0.2, send: 0.5 },
  synth: { waves: [["sawtooth", 1, 0.6], ["square", 0.5, 0.3]], level: 0.07, filter: 1700, attack: 0.02, release: 0.15, decay: 2, pan: 0.25, send: 0.25 },
  flute: { waves: [["sine", 1, 1], ["triangle", 2, 0.14]], level: 0.12, filter: 2600, attack: 0.09, release: 0.25, decay: 0, pan: 0.15, send: 0.45 },
  guitar: { waves: [["triangle", 1, 1], ["sawtooth", 1, 0.16], ["sine", 2, 0.25]], level: 0.12, filter: 2400, attack: 0.004, release: 0.18, decay: 0.8, pan: -0.3, send: 0.2 },
  bell: { waves: [["sine", 1, 1], ["sine", 2.76, 0.3], ["sine", 5.4, 0.1]], level: 0.09, filter: 9000, attack: 0.002, release: 0.9, decay: 1.2, pan: 0.35, send: 0.5 },
};

export async function renderMusic(plan: MusicPlan, durationSec?: number): Promise<Blob> {
  const duration = clamp(durationSec || plan.length || 30, 4, MAX_MUSIC_SECONDS), rate = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(rate * duration), rate);
  const bus = ctx.createGain(), reverb = ctx.createConvolver(), limiter = ctx.createDynamicsCompressor();
  reverb.buffer = impulse(ctx, 2.2); limiter.threshold.value = -6; limiter.ratio.value = 8; limiter.attack.value = 0.004;
  reverb.connect(bus); bus.connect(limiter); limiter.connect(ctx.destination);
  const fade = Math.min(2.5, duration / 6);
  bus.gain.setValueAtTime(1, Math.max(0, duration - fade)); bus.gain.linearRampToValueAtTime(0, duration);
  const outputs = new Map(Object.entries(PROFILES).map(([name, p]) => {
    const input = ctx.createGain(), pan = ctx.createStereoPanner(), send = ctx.createGain();
    pan.pan.value = p.pan; send.gain.value = p.send; input.connect(pan); pan.connect(bus); pan.connect(send); send.connect(reverb);
    return [name, input] as const;
  }));
  const random = seeded(5), noise = ctx.createBuffer(1, rate, rate), data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;

  const drum = (note: number, start: number, level: number) => {
    const gain = ctx.createGain();
    gain.connect(bus);
    if (note <= 36) {
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(130, start); osc.frequency.exponentialRampToValueAtTime(46, start + 0.12);
      gain.gain.setValueAtTime(level * 0.55, start); gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
      osc.connect(gain); osc.start(start); osc.stop(start + 0.34);
      return;
    }
    const hat = note >= 42, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), length = hat ? 0.05 : 0.16;
    source.buffer = noise; filter.type = hat ? "highpass" : "bandpass"; filter.frequency.value = hat ? 7500 : 1900; filter.Q.value = 0.6;
    gain.gain.setValueAtTime(level * (hat ? 0.13 : 0.34), start); gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    source.connect(filter); filter.connect(gain); source.start(start, random() * 0.7, length + 0.02);
  };

  for (const n of plan.notes) {
    const start = Math.max(0, n.start), level = clamp((n.velocity || 45) / 70, 0.05, 1.4);
    if (start >= duration || !Number.isFinite(n.note)) continue;
    if (n.instrument === "drum") { drum(n.note, start, level); continue; }
    const p = PROFILES[n.instrument] ?? PROFILES.synth, end = Math.min(duration, start + Math.max(0.05, n.duration)), stop = Math.min(duration, end + p.release);
    const gain = ctx.createGain(), filter = ctx.createBiquadFilter(), peak = p.level * level, attack = Math.min(p.attack, (end - start) / 3);
    filter.type = "lowpass"; filter.frequency.value = p.filter * (0.8 + 0.3 * level);
    gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(peak, start + attack);
    const held = p.decay ? Math.max(0.0002, peak * Math.exp(-(end - start - attack) / p.decay)) : peak;
    gain.gain.exponentialRampToValueAtTime(held, Math.max(start + attack + 0.001, end));
    gain.gain.exponentialRampToValueAtTime(0.0001, Math.max(end + 0.002, stop));
    for (const [type, ratio, amount] of p.waves) {
      const osc = ctx.createOscillator(), mix = ctx.createGain();
      osc.type = type; osc.frequency.value = freq(clamp(n.note, 24, 108)) * ratio; mix.gain.value = amount;
      osc.connect(mix); mix.connect(filter); osc.start(start); osc.stop(Math.max(end + 0.01, stop));
    }
    filter.connect(gain); gain.connect(outputs.get(n.instrument in PROFILES ? n.instrument : "synth")!);
  }
  const result = await ctx.startRendering();
  return encodeWavChannels([result.getChannelData(0), result.getChannelData(1)], rate);
}
