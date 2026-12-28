import type { ApiCallOptions, StyleOption, Track, VoiceOption } from "../types";
import type { NewTrack } from "../AppStore";

/** מה שהסוכן רשאי לגעת בו באתר, מחוץ לאולפן. אין כאן מחיקה מהספרייה בכוונה. */
export interface AgentHost {
  apiOpts: ApiCallOptions;
  canCreate: boolean;
  tracks: Track[];
  voices: VoiceOption[];
  allStyles: StyleOption[];
  draftText: string;
  voice: string;
  style: string;
  page: string;
  setDraftText: (text: string) => void;
  setVoice: (id: string) => void;
  setStyle: (value: string) => void;
  addTrack: (track: NewTrack) => Promise<Track>;
  renameTrack: (id: string, title: string) => Promise<void>;
  navigate: (path: string) => void;
}
export interface ToolContext { host: () => AgentHost; signal: AbortSignal; progress: (message: string) => void; depth: number }
export interface Schema { type: "object" | "string" | "number" | "integer" | "boolean" | "array"; description?: string; enum?: string[]; properties?: Record<string, Schema>; required?: string[]; items?: Schema }
export interface AgentTool {
  name: string;
  /** שם לתצוגה בצ'אט */
  label: string;
  description: string;
  parameters?: Schema;
  run: (args: any, ctx: ToolContext) => Promise<unknown> | unknown;
}
