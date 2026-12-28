import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ApiCallOptions, StyleOption, Track, TrackKind } from "./types";
import { readStoredArray, readText, writeStored, writeText, STORAGE_KEYS } from "./storage";
import { useApiKeys } from "../hooks/useApiKeys";
import { styleCatalog as baseStyleCatalog } from "./catalogs";
import { LOCAL_OWNER, adoptLocalTracks, clearTracks as clearLocal, deleteTrack, getTracks, renameTrack as renameLocal, saveTrack, storageMessage, type LocalTrack } from "./localTracks";
import { useAuth } from "./AuthContext";

export interface NewTrack {
  blob: Blob; title: string; voice: string; style: string; kind: TrackKind; duration?: number; sourceText?: string;
}

interface AppStoreValue {
  currentApiKey: string;
  savedApiKeys: string[];
  apiOpts: ApiCallOptions;
  addKey: (key: string) => void;
  removeKey: (key: string) => void;
  selectKey: (key: string) => void;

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

  /** מזהה הבעלים של ההקלטות והפרויקטים. null עד שההתחברות נבדקה. */
  ownerId: string | null;
  tracks: Track[];
  addTrack: (track: NewTrack) => Promise<Track>;
  renameTrack: (id: string, title: string) => Promise<void>;
  removeTrack: (id: string) => Promise<void>;
  clearTracks: () => Promise<void>;
  storageReady: boolean;
}

const AppStoreContext = createContext<AppStoreValue | null>(null);

function usePersistentText(key: string, fallback: string): [string, (value: string) => void] {
  const [value, setValue] = useState(() => readText(key, fallback));
  return [value, useCallback((next: string) => { setValue(next); writeText(key, next); }, [key])];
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
  const [voice, setVoice] = usePersistentText(STORAGE_KEYS.voice, "Charon");
  const [style, setStyle] = usePersistentText(STORAGE_KEYS.style, "professional");
  const [storageReady, setStorageReady] = useState(false);
  const [accent, setAccentState] = useState(readAccent);
  const [compact, setCompactState] = useState(() => readText(STORAGE_KEYS.compact) === "true");
  // כתובת אחת לכל הקלטה לאורך כל חייה, כדי שנגן פעיל לא ייקטע כשמתווספת הקלטה.
  const urls = useRef(new Map<string, string>());

  const setAccent = useCallback((value: string) => { setAccentState(value); writeStored(STORAGE_KEYS.accent, value); }, []);
  const setCompact = useCallback((value: boolean) => { setCompactState(value); writeStored(STORAGE_KEYS.compact, value); }, []);

  useEffect(() => { writeStored(STORAGE_KEYS.customStyles, customStyles); }, [customStyles]);
  useEffect(() => {
    document.documentElement.dataset.accent = accent;
    document.documentElement.classList.toggle("compact", compact);
  }, [accent, compact]);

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
    })().catch((error) => { console.error("[VoiceMaster][library]", error); if (active) setStorageReady(false); });
    return () => { active = false; };
  }, [ownerId, release, withUrl]);

  const addCustomStyle = useCallback((label: string) => {
    const value = `custom_${Date.now()}`;
    setCustomStyles((prev) => [...prev, { value, label: `מותאם אישית: ${label}`, instruction: label }]);
    return value;
  }, []);
  const removeCustomStyle = useCallback((value: string) => setCustomStyles((prev) => prev.filter((s) => s.value !== value)), []);

  const addTrack = useCallback(async (input: NewTrack): Promise<Track> => {
    const record: LocalTrack = { ...input, ownerId: ownerId || LOCAL_OWNER, id: crypto.randomUUID(), createdAt: Date.now() };
    // קודם שומרים את האודיו, ורק אחר כך מעדכנים סטטיסטיקה: תקלה בשרת לעולם לא תאבד הקלטה.
    try { await saveTrack(record); } catch (error) { throw new Error(storageMessage(error)); }
    void navigator.storage?.persist?.().catch(() => false);
    const track = withUrl(record);
    setTracks((prev) => [track, ...prev]);
    if (user && (input.kind === "narration" || input.kind === "podcast")) {
      void fetch("/api/voiceovers", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: input.title, voice: input.voice, style: input.style, kind: input.kind, sourceText: input.sourceText }),
      }).catch(() => undefined);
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
  const apiOpts = useMemo(() => ({ currentApiKey, savedApiKeys }), [currentApiKey, savedApiKeys]);

  const value: AppStoreValue = {
    ...apiKeys, apiOpts, customStyles, allStyles, addCustomStyle, removeCustomStyle,
    draftText, setDraftText, voice, setVoice, style, setStyle, accent, setAccent, compact, setCompact,
    ownerId, tracks, addTrack, renameTrack, removeTrack, clearTracks, storageReady,
  };
  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
}

export function useAppStore() {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error("useAppStore must be used within AppStoreProvider");
  return ctx;
}
