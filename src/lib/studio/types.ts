import type { Primitive } from "./effects";

export type ClipKind = "narration" | "podcast" | "story" | "upload" | "music" | "effect" | "recording" | "mix" | "audio" | "pattern";
export type TrackRole = "voice" | "music" | "effect" | "audio";

/** קובץ שמע גולמי. אינו משתנה לעולם: כל עריכה היא של קליפים שמצביעים אליו. */
export interface Source {
  id: string;
  name: string;
  kind: ClipKind;
  blob: Blob;
  duration: number;
  /** פסגות (0..1) בקצב PEAK_RATE לשנייה */
  peaks: Float32Array;
  /** מקור חיצוני (הקלטה מהספרייה), כדי לא לשמור אותו קובץ פעמיים */
  origin?: string;
  /** זנב הדהוד אחרי סוף הקטע השימושי (בתבניות בלבד) */
  tail?: number;
  createdAt: number;
}

export interface ClipEffectRef { type: string; amount: number }

export interface Clip {
  id: string;
  trackId: string;
  sourceId: string;
  name: string;
  kind: ClipKind;
  /** מיקום על ציר הזמן, בשניות */
  start: number;
  /** נקודת ההתחלה והאורך בתוך המקור, בשניות של המקור */
  offset: number;
  length: number;
  speed: number;
  /** שמירה על גובה הקול בשינוי מהירות */
  keepPitch: boolean;
  /** שינוי גובה בחצאי טונים */
  pitch: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
  effects: ClipEffectRef[];
}

export interface StudioTrack {
  id: string;
  name: string;
  role: TrackRole;
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  low: number;
  mid: number;
  high: number;
  /** 0..1 */
  compress: number;
  reverb: number;
  /** הנמכה אוטומטית מתחת לדיבור, בדציבלים (0 = כבוי) */
  duck: number;
  /** מעברי ההנמכה בשניות, ורגישות 0 עד 1. חסר = ברירת המחדל */
  duckAttack?: number; duckRelease?: number; duckHold?: number; duckSensitivity?: number;
  /** סינון רעמים ורחש נמוך, בהרץ (0 = כבוי) */
  lowCut: number;
  /** אפקטים על כל הערוץ, לפי הסדר */
  effects: ClipEffectRef[];
  /** עקומת עוצמה לאורך הזמן. ריק = ללא אוטומציה */
  automation: AutomationPoint[];
  /** גוון מותאם אישית, 0 עד 360. חסר = לפי סוג הערוץ */
  hue?: number;
}
export interface AutomationPoint { time: number; value: number }
export interface Marker { id: string; time: number; name: string }

/** תו בתבנית. step ו-length ביחידות של שש-עשרית. */
export interface Note { step: number; length: number; key: number; velocity: number }
export interface SynthParams {
  cutoff: number; resonance: number; attack: number; decay: number; sustain: number; release: number;
  tune: number; vibrato: number; drive: number; reverb: number; delay: number;
}
export interface Channel {
  id: string; name: string;
  /** מזהה צליל מוכן, או "sample" */
  preset: string;
  sampleId?: string;
  params: Partial<SynthParams>;
  volume: number; pan: number; mute: boolean;
  /** התו שמנוגן בלחיצה על צעד */
  root: number;
  notes: Note[];
}
export interface Pattern { id: string; name: string; bars: number; swing: number; channels: Channel[] }

export interface Project {
  id: string;
  ownerId: string;
  name: string;
  tracks: StudioTrack[];
  clips: Clip[];
  master: { volume: number; limiter: boolean; effects: ClipEffectRef[] };
  bpm: number;
  /** פעימות בתיבה */
  beats: number;
  markers: Marker[];
  patterns: Pattern[];
  loop: { start: number; end: number } | null;
  createdAt: number;
  updatedAt: number;
}

export interface CustomEffect { id: string; label: string; nodes: Primitive[] }
export interface Range { start: number; end: number; trackId: string | null }

export const PEAK_RATE = 100;
export const MIN_CLIP = 0.02;
/** שש שעות: גבול קובץ WAV בודד הוא 4GB, שהם מעט יותר מזה. */
export const MAX_PROJECT_SECONDS = 6 * 60 * 60;
export const clipDuration = (clip: Clip) => clip.length / clip.speed;
export const clipEnd = (clip: Clip) => clip.start + clip.length / clip.speed;
export const projectEnd = (project: Project) => project.clips.reduce((end, clip) => Math.max(end, clipEnd(clip)), 0);

export const PATTERN_PREFIX = "pattern:";
export const patternIdOf = (clip: Clip) => (clip.sourceId.startsWith(PATTERN_PREFIX) ? clip.sourceId.slice(PATTERN_PREFIX.length) : null);
/** האורך שאפשר לערוך, בלי זנב ההדהוד. */
export const usableDuration = (source: Source) => source.duration - (source.tail ?? 0);
export const barSeconds = (project: Pick<Project, "bpm" | "beats">) => (60 / project.bpm) * project.beats;
export const patternSeconds = (pattern: Pattern, project: Pick<Project, "bpm" | "beats">) => pattern.bars * barSeconds(project);
export const patternSteps = (pattern: Pattern, beats: number) => pattern.bars * beats * 4;
