import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ApiCallOptions, StyleOption, Track, TrackKind } from "./types";
import { readStoredArray, readText, writeStored, writeText, STORAGE_KEYS } from "./storage";
import { useApiKeys } from "../hooks/useApiKeys";
import { styleCatalog as baseStyleCatalog } from "./catalogs";
import { openStories } from "./story";
import { LOCAL_OWNER, adoptLocalTracks, clearTracks as clearLocal, deleteTrack, getTracks, renameTrack as renameLocal, saveTrack, storageMessage, type LocalTrack } from "./localTracks";
import { useAuth } from "./AuthContext";
import { useDarkMode } from "../hooks/useDarkMode";
import { hasSpeechKey, providerOf, type SpeechProvider } from "./speech";
import { forgetEleven } from "./elevenlabs";
import { setUsageAccount } from "./usage";
import { markSent, podcastRecord, sendMissing } from "./podcastLog";
import "./myDirections";
import { getPrefs } from "./prefs";
import { requestAutoplay } from "./playhead";
import { notify } from "./notify";
import { adoptLocalVoices, cleanVoices, mergeVoices, readVoices, rememberVoice, startingVoice, writeVoices } from "./voiceMemory";

export interface NewTrack {
  blob: Blob; title: string; voice: string; style: string; kind: TrackKind; duration?: number; sourceText?: string; timing?: number[]; model?: string;
  /** קובץ שהמשתמש העלה או מיקס שייצא: אין צורך להודיע שהוא מוכן */
  quiet?: boolean;
}

interface AppStoreValue {
  currentApiKey: string;
  savedApiKeys: string[];
  apiOpts: ApiCallOptions;
  addKey: (key: string) => void;
  removeKey: (key: string) => void;
  selectKey: (key: string) => void;
  elevenKey: string;
  setElevenKey: (key: string) => void;
  groqKey: string;
  setGroqKey: (key: string) => void;
  /** ספק הקריינות, לפי הקול שנבחר */
  provider: SpeechProvider;
  setProvider: (provider: SpeechProvider) => void;
  /** יש מפתח לספק הקריינות הנוכחי */
  canSpeak: boolean;

  customStyles: StyleOption[];
  allStyles: StyleOption[];
  addCustomStyle: (label: string) => string;
  removeCustomStyle: (value: string) => void;

  draftText: string;
  setDraftText: (text: string) => void;
  voice: string;
  setVoice: (voice: string) => void;
  style: string;
  setStyle: (style: string) => void;
  accent: string;
  setAccent: (accent: string) => void;
  compact: boolean;
  setCompact: (compact: boolean) => void;
  /** גוון לצבע ההדגשה "custom", 0 עד 360 */
  accentHue: number;
  setAccentHue: (hue: number) => void;
  /** נראות תמונת הרקע, 0 עד 100 */
  backdrop: number;
  setBackdrop: (value: number) => void;
  /** גודל הטקסט באחוזים, 85 עד 160 */
  textSize: number;
  setTextSize: (value: number) => void;

  /** מזהה הבעלים של ההקלטות והפרויקטים. null עד שההתחברות נבדקה. */
  ownerId: string | null;
  tracks: Track[];
  addTrack: (track: NewTrack) => Promise<Track>;
  renameTrack: (id: string, title: string) => Promise<void>;
  removeTrack: (id: string) => Promise<void>;
  clearTracks: () => Promise<void>;
  storageReady: boolean;
}

const READY: Record<TrackKind, string> = { narration: "הקריינות מוכנה", podcast: "הפודקאסט מוכן", story: "הסיפור מוכן", music: "המוזיקה מוכנה", mix: "המיקס מוכן", audio: "קובץ השמע מוכן" };
const AppStoreContext = createContext<AppStoreValue | null>(null);

function usePersistentText(key: string, fallback: string): [string, (value: string) => void] {
  const [value, setValue] = useState(() => readText(key, fallback));
  return [value, useCallback((next: string) => { setValue(next); writeText(key, next); }, [key])];
}

export const ACCENTS = [{ name: "blue", label: "כחול", color: "#5b61e8" }, { name: "violet", label: "סגול", color: "#8b5cf6" }, { name: "sun", label: "זהב", color: "#e0a020" }, { name: "teal", label: "טורקיז", color: "#159a94" }, { name: "rose", label: "ארגמן", color: "#c43d63" }, { name: "green", label: "ירוק", color: "#2b9a5e" }];
function usePersistentNumber(key: string, fallback: number, min: number, max: number): [number, (value: number) => void] {
  const fix = useCallback((v: number) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback), [fallback, max, min]);
  const [value, setValue] = useState(() => fix(Number(readText(key, String(fallback)))));
  return [value, useCallback((next: number) => { setValue(fix(next)); writeText(key, String(fix(next))); }, [fix, key])];
}

/** גוון אישי בבהירות שמבטיחה קריאות: כהה על רקע בהיר ובהיר על רקע כהה. */
function hueColor(hue: number, dark: boolean): string {
  const target = dark ? 0.42 : 0.1, channel = (l: number, n: number) => { const k = (n + hue / 30) % 12; return l - 0.7 * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  let rgb = [0, 0, 0];
  for (let l = 0.05; l < 0.97; l += 0.01) {
    rgb = [0, 8, 4].map((n) => channel(l, n));
    const [r, g, b] = rgb.map((v) => (v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    if (0.2126 * r + 0.7152 * g + 0.0722 * b >= target) break;
  }
  return rgb.map((v) => Math.round(v * 255)).join(" ");
}
function readAccent(): string {
  try { const value = JSON.parse(readText(STORAGE_KEYS.accent, '"blue"')); return typeof value === "string" ? value : "blue"; }
  catch { return "blue"; }
}

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const apiKeys = useApiKeys();
  const { user, loading } = useAuth();
  const ownerId = loading ? null : user?.userId ?? LOCAL_OWNER;
  const [customStyles, setCustomStyles] = useState<StyleOption[]>(() => readStoredArray<StyleOption>(STORAGE_KEYS.customStyles));
  const [tracks, setTracks] = useState<Track[]>([]);
  const [draftText, setDraftText] = usePersistentText(STORAGE_KEYS.draft, "");
  const [voice, showVoice] = useState(() => startingVoice(readVoices(ownerId || LOCAL_OWNER)));
  // מה שנבחר בביקור הזה, לכל ספק. נשמר לביקור הבא רק אחרי שהופקה קריינות בקול הזה.
  const picked = useRef<Partial<Record<SpeechProvider, string>>>({}), lastOwner = useRef<string | null>(null);
  const setVoice = useCallback((id: string) => { picked.current[providerOf(id)] = id; showVoice(id); }, []);
  useEffect(() => { if (ownerId) try { openStories(ownerId); } catch { /* אחסון מלא: הסיפורים נשארים כפי שהיו */ } }, [ownerId]);
  useEffect(() => {
    if (!ownerId) return;
    if (lastOwner.current && lastOwner.current !== ownerId) picked.current = {};
    lastOwner.current = ownerId;
    const suggest = (memory: ReturnType<typeof readVoices>) => { if (!Object.keys(picked.current).length) showVoice(startingVoice(memory)); };
    if (ownerId === LOCAL_OWNER) return suggest(readVoices(ownerId));
    suggest(adoptLocalVoices(ownerId));
    let active = true;
    // הקול שהופק במכשיר אחר, אם הוא חדש יותר.
    fetch("/api/voiceovers", { credentials: "same-origin" }).then(async (r) => {
      if (!r.ok || !active) return;
      const merged = mergeVoices(readVoices(ownerId), cleanVoices((await r.json()).voices));
      if (!active) return;
      writeVoices(ownerId, merged); suggest(merged);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [ownerId]);
  const [style, setStyle] = usePersistentText(STORAGE_KEYS.style, "professional");
  const [elevenKey, saveElevenKey] = usePersistentText(STORAGE_KEYS.elevenKey, ""), [groqKey, saveGroqKey] = usePersistentText(STORAGE_KEYS.groqKey, "");
  const setElevenKey = useCallback((key: string) => { forgetEleven(); saveElevenKey(key.trim()); }, [saveElevenKey]), setGroqKey = useCallback((key: string) => saveGroqKey(key.trim()), [saveGroqKey]);
  const provider = providerOf(voice);
  const setProvider = useCallback((next: SpeechProvider) => {
    if (next === providerOf(voice)) return;
    picked.current[providerOf(voice)] ??= voice;
    setVoice(picked.current[next] ?? startingVoice(readVoices(ownerId || LOCAL_OWNER), next));
  }, [ownerId, setVoice, voice]);
  const { isDark } = useDarkMode();
  const [storageReady, setStorageReady] = useState(false);
  const [accent, setAccentState] = useState(readAccent);
  const [compact, setCompactState] = useState(() => readText(STORAGE_KEYS.compact) === "true");
  const [accentHue, setAccentHue] = usePersistentNumber(STORAGE_KEYS.customAccent, 200, 0, 360);
  const [backdrop, setBackdrop] = usePersistentNumber(STORAGE_KEYS.backdrop, 70, 0, 100);
  const [textSize, setTextSize] = usePersistentNumber(STORAGE_KEYS.textSize, 100, 85, 160);
  // כתובת אחת לכל הקלטה לאורך כל חייה, כדי שנגן פעיל לא ייקטע כשמתווספת הקלטה.
  const urls = useRef(new Map<string, string>());

  const setAccent = useCallback((value: string) => { setAccentState(value); writeStored(STORAGE_KEYS.accent, value); }, []);
  const setCompact = useCallback((value: boolean) => { setCompactState(value); writeStored(STORAGE_KEYS.compact, value); }, []);

  useEffect(() => { setUsageAccount(!!user); }, [user]);
  useEffect(() => { writeStored(STORAGE_KEYS.customStyles, customStyles); }, [customStyles]);
  useEffect(() => {
    document.documentElement.dataset.accent = accent;
    document.documentElement.classList.toggle("compact", compact);
    const { style: root } = document.documentElement;
    if (accent === "custom") root.setProperty("--brand", hueColor(accentHue, isDark)); else root.removeProperty("--brand");
    root.setProperty("--backdrop", String(backdrop / 100));
    root.fontSize = textSize === 100 ? "" : `${textSize}%`;
  }, [accent, compact, accentHue, backdrop, textSize, isDark]);

  const withUrl = useCallback(({ ownerId: _owner, ...track }: LocalTrack): Track => {
    let url = urls.current.get(track.id);
    if (!url) { url = URL.createObjectURL(track.blob); urls.current.set(track.id, url); }
    return { ...track, url };
  }, []);
  const release = useCallback((id: string) => {
    const url = urls.current.get(id);
    if (url) URL.revokeObjectURL(url);
    urls.current.delete(id);
  }, []);

  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    (async () => {
      if (ownerId !== LOCAL_OWNER) await adoptLocalTracks(ownerId);
      const loaded = await getTracks(ownerId);
      if (!active) return;
      const ids = new Set(loaded.map((t) => t.id));
      [...urls.current.keys()].forEach((id) => { if (!ids.has(id)) release(id); });
      setTracks(loaded.map(withUrl));
      setStorageReady(true);
      void sendMissing(ownerId, loaded).catch(() => undefined);
    })().catch((error) => { console.error("[VoiceMaster][library]", error); if (active) setStorageReady(false); });
    return () => { active = false; };
  }, [ownerId, release, withUrl]);

  const addCustomStyle = useCallback((label: string) => {
    const value = `custom_${Date.now()}`;
    setCustomStyles((prev) => [...prev, { value, label: `מותאם אישית: ${label}`, instruction: label }]);
    return value;
  }, []);
  const removeCustomStyle = useCallback((value: string) => setCustomStyles((prev) => prev.filter((s) => s.value !== value)), []);

  const addTrack = useCallback(async ({ quiet, ...input }: NewTrack): Promise<Track> => {
    const record: LocalTrack = { ...input, ownerId: ownerId || LOCAL_OWNER, id: crypto.randomUUID(), createdAt: Date.now() };
    // קודם שומרים את האודיו, ורק אחר כך מעדכנים סטטיסטיקה: תקלה בשרת לעולם לא תאבד הקלטה.
    try { await saveTrack(record); } catch (error) { throw new Error(storageMessage(error)); }
    if (input.kind === "narration") rememberVoice(record.ownerId, input.voice);
    void navigator.storage?.persist?.().catch(() => false);
    const track = withUrl(record);
    setTracks((prev) => [track, ...prev]);
    if (!quiet) notify({ type: "speech", title: READY[input.kind], body: track.title, href: "/history", key: `track:${track.id}` });
    if (!quiet && input.kind !== "audio" && getPrefs().autoplay) requestAutoplay(track.id);
    if (user && (input.kind === "narration" || input.kind === "podcast" || input.kind === "story")) {
      void fetch("/api/voiceovers", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: input.kind, voice: input.kind === "narration" ? input.voice : undefined, characters: input.sourceText?.length ?? 0, podcast: input.kind === "podcast" ? podcastRecord(track) : undefined }),
      }).then(async (response) => { if (response.ok && input.kind === "podcast" && (await response.json()).recorded) markSent(record.ownerId, [record.id]); }).catch(() => undefined);
    }
    return track;
  }, [ownerId, user, withUrl]);

  const renameTrack = useCallback(async (id: string, title: string) => {
    if (!ownerId || !title.trim()) return;
    await renameLocal(ownerId, id, title.trim());
    setTracks((prev) => prev.map((t) => (t.id === id ? { ...t, title: title.trim() } : t)));
  }, [ownerId]);

  const removeTrack = useCallback(async (id: string) => {
    if (ownerId) await deleteTrack(ownerId, id);
    setTracks((prev) => prev.filter((track) => track.id !== id));
    release(id);
  }, [ownerId, release]);

  const clearTracks = useCallback(async () => {
    if (ownerId) await clearLocal(ownerId);
    setTracks([]);
    [...urls.current.keys()].forEach(release);
  }, [ownerId, release]);

  const allStyles = useMemo(() => [...baseStyleCatalog, ...customStyles], [customStyles]);
  const { currentApiKey, savedApiKeys } = apiKeys;
  const apiOpts = useMemo(() => ({ currentApiKey, savedApiKeys, elevenKey, groqKey }), [currentApiKey, savedApiKeys, elevenKey, groqKey]);

  const value: AppStoreValue = {
    ...apiKeys, elevenKey, setElevenKey, groqKey, setGroqKey, provider, setProvider, canSpeak: hasSpeechKey(provider, apiOpts), apiOpts, customStyles, allStyles, addCustomStyle, removeCustomStyle,
    draftText, setDraftText, voice, setVoice, style, setStyle, accent, setAccent, compact, setCompact, accentHue, setAccentHue, backdrop, setBackdrop, textSize, setTextSize,
    ownerId, tracks, addTrack, renameTrack, removeTrack, clearTracks, storageReady,
  };
  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
}

export function useAppStore() {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error("useAppStore must be used within AppStoreProvider");
  return ctx;
}
