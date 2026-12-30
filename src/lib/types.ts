export interface VoiceOption {
  id: string;
  name: string;
  description: string;
  gender?: "male" | "female" | "neutral";
  pitch?: string;
  /** דוגמה מוכנה של הספק, בלי עלות */
  previewUrl?: string;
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

export type TrackKind = "narration" | "podcast" | "story" | "music" | "mix" | "audio";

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
  /** זמן ההתחלה של כל מילה בשניות, לכתוביות */
  timing?: number[];
  /** המודל שבו הופק */
  model?: string;
}

export interface ApiCallOptions {
  currentApiKey: string;
  savedApiKeys: string[];
  /** מפתחות של ספקים נוספים, כשהוגדרו */
  elevenKey?: string;
  groqKey?: string;
}

export interface SpeakerConfig {
  name: string;
  voice: string;
}
