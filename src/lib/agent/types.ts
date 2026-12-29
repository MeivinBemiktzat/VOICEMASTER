import type { ApiCallOptions, StyleOption, Track, VoiceOption } from "../types";
import type { NewTrack } from "../AppStore";
import type { SpeechProvider } from "../speech";

/** מה שהסוכן רשאי לגעת בו באתר, מחוץ לאולפן. מחיקה עוברת תמיד דרך confirm. */
export interface AgentHost {
  apiOpts: ApiCallOptions;
  canCreate: boolean;
  tracks: Track[];
  voices: VoiceOption[];
  allStyles: StyleOption[];
  draftText: string;
  voice: string;
  style: string;
  provider: SpeechProvider;
  page: string;
  setDraftText: (text: string) => void;
  setVoice: (id: string) => void;
  setStyle: (value: string) => void;
  addTrack: (track: NewTrack) => Promise<Track>;
  renameTrack: (id: string, title: string) => Promise<void>;
  removeTrack: (id: string) => Promise<void>;
  setAccent: (name: string) => void;
  setAccentHue: (hue: number) => void;
  setCompact: (compact: boolean) => void;
  setBackdrop: (value: number) => void;
  setTextSize: (value: number) => void;
  navigate: (path: string) => void;
}
export interface ToolContext { host: () => AgentHost; signal: AbortSignal; progress: (message: string, fraction?: number) => void; /** מציג נגן של הקלטה בתוך השיחה */ show?: (trackId: string) => void; /** שואל את המשתמש בפאנל, ומחכה לתשובה */ confirm: (question: string) => Promise<boolean>; depth: number }
export interface Schema { type: "object" | "string" | "number" | "integer" | "boolean" | "array"; description?: string; enum?: string[]; properties?: Record<string, Schema>; required?: string[]; items?: Schema }
export interface AgentTool {
  name: string;
  /** שם לתצוגה בצ'אט */
  label: string;
  description: string;
  parameters?: Schema;
  run: (args: any, ctx: ToolContext) => Promise<unknown> | unknown;
}
