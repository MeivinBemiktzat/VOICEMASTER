export function readStoredArray<T>(key: string): T[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? (value as T[]) : [];
  } catch {
    return [];
  }
}

export function writeStored(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** שמות המפתחות זהים לאתר המקורי, כדי שמפתחות שמורים ימשיכו לעבוד. */
export const STORAGE_KEYS = {
  apiKeys: "gemini_api_keys",
  legacyApiKey: "gemini_api_key",
  activeApiKey: "gemini_active_api_key",
  customStyles: "custom_voice_styles",
  darkMode: "voice_master_dark_mode",
  accent: "voice_master_accent",
  compact: "voice_master_compact",
  customAccent: "voice_master_accent_hue",
  backdrop: "voice_master_backdrop",
  textSize: "voice_master_text_size",
  voice: "voicemaster_voice",
  style: "voicemaster_style",
  draft: "voicemaster_draft",
  elevenKey: "voicemaster_eleven_key",
  groqKey: "voicemaster_groq_key",
};

export function readText(key: string, fallback = ""): string {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
export function writeText(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* אחסון חסום או מלא */ }
}
