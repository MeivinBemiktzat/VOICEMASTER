export interface VoiceOption {
  id: string;
  name: string;
  description: string;
  gender?: "male" | "female" | "neutral";
  pitch?: string;
}

export interface VoiceCatalog {
  male: VoiceOption[];
  female: VoiceOption[];
}

export interface StyleOption {
  value: string;
  label: string;
  instruction?: string;
}

export type TrackKind = "narration" | "podcast" | "music" | "mix";

export interface Track {
  id: string;
  title: string;
  voice: string;
  style: string;
  url: string;
  blob: Blob;
  createdAt: number;
  kind: TrackKind;
  duration?: number;
  sourceText?: string;
}

export interface ApiCallOptions {
  currentApiKey: string;
  savedApiKeys: string[];
}

export interface SpeakerConfig {
  name: string;
  voice: string;
}
