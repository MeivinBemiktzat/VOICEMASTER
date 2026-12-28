import type { Primitive } from "./effects";

export type ClipKind = "narration" | "podcast" | "upload" | "music" | "effect" | "recording" | "mix";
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
}

export interface Project {
  id: string;
  ownerId: string;
  name: string;
  tracks: StudioTrack[];
  clips: Clip[];
  master: { volume: number; limiter: boolean };
  loop: { start: number; end: number } | null;
  createdAt: number;
  updatedAt: number;
}

export interface CustomEffect { id: string; label: string; nodes: Primitive[] }
export interface Range { start: number; end: number; trackId: string | null }

export const PEAK_RATE = 100;
export const MIN_CLIP = 0.02;
export const MAX_PROJECT_SECONDS = 60 * 60;
export const clipDuration = (clip: Clip) => clip.length / clip.speed;
export const clipEnd = (clip: Clip) => clip.start + clip.length / clip.speed;
export const projectEnd = (project: Project) => project.clips.reduce((end, clip) => Math.max(end, clipEnd(clip)), 0);
