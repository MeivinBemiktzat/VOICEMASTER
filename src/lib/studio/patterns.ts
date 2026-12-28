import { patternIdOf, patternSeconds, type Channel, type Note, type Pattern, type Project } from "./types";
import { presetDef } from "./instruments";
import type { MusicPlan } from "../music";

/** פעולות טהורות על תבניות נגינה. התבנית היא תווים בלבד; הצליל נוצר ממנה מחדש בכל שינוי. */
const newId = () => crypto.randomUUID();
export const MIN_BPM = 40, MAX_BPM = 220, MAX_BARS = 16;

export function makeChannel(preset: string, notes: Note[] = [], patch: Partial<Channel> = {}): Channel {
  const def = presetDef(preset);
  return { id: newId(), name: def.label, preset, params: {}, volume: def.volume ?? 0.8, pan: 0, mute: false, root: def.root, notes, ...patch };
}
const hits = (preset: string, steps: number[], velocity = 0.8): Channel => makeChannel(preset, steps.map((step) => ({ step, length: 1, key: presetDef(preset).root, velocity })));
export const makePattern = (name: string, channels: Channel[] = ["kick", "snare", "hat", "clap"].map((p) => makeChannel(p)), bars = 1): Pattern => ({ id: newId(), name, bars, swing: 0, channels });

const every = (n: number, from = 0) => Array.from({ length: Math.ceil((16 - from) / n) }, (_, i) => from + i * n);
/** מקצבים מוכנים של תיבה אחת ב-4/4. */
export const BEATS: Array<{ id: string; label: string; make: () => Channel[] }> = [
  { id: "basic", label: "מקצב בסיסי", make: () => [hits("kick", [0, 8]), hits("snare", [4, 12]), hits("hat", every(2), 0.5)] },
  { id: "calm", label: "רגוע", make: () => [hits("kick", [0, 10], 0.6), hits("rim", [4, 12], 0.45), hits("shaker", every(2), 0.35)] },
  { id: "drive", label: "נמרץ", make: () => [hits("kick", every(4)), hits("clap", [4, 12]), hits("openhat", every(4, 2), 0.5), hits("hat", every(1), 0.3)] },
  { id: "march", label: "מצעד", make: () => [hits("kick", [0, 8]), hits("snare", [0, 4, 6, 8, 12, 13, 14, 15], 0.6), hits("crash", [0], 0.4)] },
  { id: "corporate", label: "עסקי קליל", make: () => [hits("kick", [0, 6, 8]), hits("clap", [4, 12], 0.5), hits("shaker", every(2, 1), 0.4), hits("tambourine", [4, 12], 0.35)] },
  { id: "suspense", label: "דופק מתח", make: () => [hits("kick", [0, 3], 0.7), hits("tom", [8, 11], 0.6), hits("hat", every(4), 0.3)] },
  { id: "hands", label: "מחיאות כף", make: () => [hits("clap", [0, 3, 6, 10, 12]), hits("tom", [0, 8], 0.6)] },
  { id: "intro", label: "גלגול פתיחה", make: () => [makeChannel("snare", Array.from({ length: 16 }, (_, i) => ({ step: i, length: 1, key: 60, velocity: 0.2 + i * 0.05 }))), hits("crash", [0], 0.3), hits("kick", every(4), 0.6)] },
];
export const beatPattern = (id: string): Pattern => { const beat = BEATS.find((b) => b.id === id) ?? BEATS[0]; return makePattern(beat.label, beat.make()); };

const PLAN_PRESETS: Record<string, string> = { piano: "piano", bass: "bass", strings: "strings", synth: "lead", flute: "flute", guitar: "guitar", bell: "bell" };
/** הופך תכנית מוזיקה לתבנית שאפשר לערוך תו אחר תו. */
export function planToPattern(plan: MusicPlan, name: string, bars = 8, beats = 4): Pattern {
  const step = 60 / plan.tempo / 4, limit = bars * beats * 4, groups = new Map<string, Note[]>();
  for (const n of plan.notes) {
    const at = Math.round((n.start / step) * 4) / 4;
    if (at >= limit) continue;
    const preset = n.instrument === "drum" ? (n.note <= 36 ? "kick" : n.note >= 42 ? "hat" : "snare") : PLAN_PRESETS[n.instrument] ?? "piano";
    const list = groups.get(preset) ?? [];
    list.push({ step: at, length: Math.max(0.25, Math.min(limit - at, Math.round(n.duration / step))), key: n.instrument === "drum" ? presetDef(preset).root : n.note, velocity: Math.min(1, n.velocity / 80) });
    groups.set(preset, list);
  }
  return makePattern(name, [...groups].map(([preset, notes]) => makeChannel(preset, notes)), bars);
}

const sameSpan = (a: number, b: number) => Math.abs(a - b) < 0.02;
/** מתאים את הקליפים של התבנית לאורך חדש: קליפ מלא נשאר מלא, קליפ חתוך נשאר בגבולות. */
function refit(project: Project, id: string, before: number, after: number): Project {
  if (sameSpan(before, after)) return project;
  return { ...project, clips: project.clips.flatMap((c) => {
    if (patternIdOf(c) !== id) return [c];
    if (c.offset < 0.02 && sameSpan(c.length, before)) return [{ ...c, offset: 0, length: after }];
    const length = Math.min(c.length, after - c.offset);
    return length > 0.02 ? [{ ...c, length }] : [];
  }) };
}
export function mapPattern(project: Project, id: string, change: (pattern: Pattern) => Pattern): Project {
  const old = project.patterns.find((p) => p.id === id);
  if (!old) return project;
  const next = change(old);
  if (next === old) return project;
  return refit({ ...project, patterns: project.patterns.map((p) => (p.id === id ? next : p)) }, id, patternSeconds(old, project), patternSeconds(next, project));
}
export const mapChannel = (project: Project, patternId: string, channelId: string, change: (channel: Channel) => Channel): Project =>
  mapPattern(project, patternId, (p) => ({ ...p, channels: p.channels.map((c) => (c.id === channelId ? change(c) : c)) }));

/** שינוי קצב: קליפים של תבניות נשארים על אותה תיבה; הקלטות נשארות במקומן ובאורכן. */
export function setTempo(project: Project, bpm: number, beats = project.beats): Project {
  const tempo = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm * 10) / 10)), meter = Math.min(12, Math.max(2, Math.round(beats)));
  if (tempo === project.bpm && meter === project.beats) return project;
  const ratio = project.bpm / tempo;
  let next: Project = { ...project, bpm: tempo, clips: project.clips.map((c) => patternIdOf(c) ? { ...c, start: c.start * ratio, offset: c.offset * ratio, length: c.length * ratio } : c) };
  if (meter !== project.beats) for (const p of project.patterns) next = refit(next, p.id, patternSeconds(p, next), patternSeconds(p, { bpm: tempo, beats: meter }));
  return { ...next, beats: meter };
}

export function toggleStep(channel: Channel, step: number): Channel {
  const at = (n: Note) => Math.floor(n.step + 0.001) === step;
  return { ...channel, notes: channel.notes.some(at) ? channel.notes.filter((n) => !at(n)) : [...channel.notes, { step, length: 1, key: channel.root, velocity: 0.8 }] };
}
export const cleanNotes = (notes: unknown, limit: number, root: number): Note[] => (Array.isArray(notes) ? notes : []).slice(0, 2000).map((n: any) => ({
  step: Math.max(0, Number(n?.step)), length: Math.max(0.25, Number(n?.length ?? 1)), key: Math.round(Math.min(108, Math.max(21, Number(n?.key ?? root)))), velocity: Math.min(1, Math.max(0.05, Number(n?.velocity ?? 0.8))),
})).filter((n) => [n.step, n.length, n.key, n.velocity].every(Number.isFinite) && n.step < limit).map((n) => ({ ...n, length: Math.min(n.length, limit - n.step) }));

const NAMES = ["דו", "דו♯", "רה", "רה♯", "מי", "פה", "פה♯", "סול", "סול♯", "לה", "לה♯", "סי"];
export const keyName = (key: number) => `${NAMES[key % 12]} ${Math.floor(key / 12) - 1}`;
export const isBlackKey = (key: number) => [1, 3, 6, 8, 10].includes(key % 12);
