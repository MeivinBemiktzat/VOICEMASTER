import { useSyncExternalStore } from "react";
import { clipDuration, clipEnd, patternIdOf, patternSeconds, PATTERN_PREFIX, usableDuration, MAX_PROJECT_SECONDS, PEAK_RATE, projectEnd, type Clip, type ClipKind, type Project, type Range, type Pattern, type Source, type StudioTrack, type TrackRole } from "./types";
import * as edits from "./edits";
import * as db from "./db";
import { activeRegions, loudnessGain } from "./dsp";
import { decodeBlob, RATE, peaksOf, primeSource, releaseSources, sourceBuffer, sourceRange } from "./engine";
import { LONG_SECONDS, longReader } from "./longAudio";
import { renderFile } from "./render";
import type { ExportFormat } from "./exporter";
import { PATTERN_TAIL, renderPattern } from "./instruments";
import { makePattern } from "./patterns";
import { LOCAL_OWNER, storageMessage } from "../localTracks";

export type Tool = "select" | "razor" | "draw" | "erase" | "mute" | "slip";
export type Dock = "mixer" | "rack" | "piano" | "sound";
export type SnapMode = "auto" | "bar" | "beat" | "step" | "second";
export interface StudioView {
  dock: Dock | null; browser: boolean; inspector: boolean; ruler: "time" | "bars"; snapTo: SnapMode; lane: number;
  automation: boolean; metronome: boolean; countIn: boolean; overview: boolean;
}
const VIEW_KEY = "voicemaster_studio_view";
const DEFAULT_VIEW: StudioView = { dock: null, browser: true, inspector: true, ruler: "time", snapTo: "auto", lane: 72, automation: false, metronome: false, countIn: false, overview: true };
function readView(): StudioView { try { return { ...DEFAULT_VIEW, ...JSON.parse(localStorage.getItem(VIEW_KEY) || "{}"), metronome: false }; } catch { return DEFAULT_VIEW; } }
export type SaveState = "saved" | "saving" | "error";

export interface StudioState {
  ready: boolean;
  project: Project;
  sources: Map<string, Source>;
  selection: string[];
  selectedTrack: string | null;
  range: Range | null;
  tool: Tool;
  snap: boolean;
  zoom: number;
  busy: string | null;
  canUndo: string | null;
  canRedo: string | null;
  save: SaveState;
  clipboard: Clip[];
  view: StudioView;
  activePattern: string | null;
  activeChannel: string | null;
}

const listeners = new Set<() => void>();
let state: StudioState = {
  ready: false, project: edits.makeProject(LOCAL_OWNER), sources: new Map(), selection: [], selectedTrack: null, range: null,
  tool: "select", snap: true, zoom: 40, busy: null, canUndo: null, canRedo: null, save: "saved", clipboard: [], view: readView(), activePattern: null, activeChannel: null,
};
type Entry = { label: string; project: Project };
let undoStack: Entry[] = [], redoStack: Entry[] = [], gesture: Entry | null = null;

export const getStudio = () => state;
export const subscribeStudio = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useStudio = () => useSyncExternalStore(subscribeStudio, getStudio);

export function setStudio(patch: Partial<StudioState>) {
  state = { ...state, ...patch };
  if (patch.project || patch.ready) queuePatterns();
  listeners.forEach((listener) => listener());
}
export function setView(patch: Partial<StudioView>) {
  setStudio({ view: { ...state.view, ...patch } });
  try { localStorage.setItem(VIEW_KEY, JSON.stringify(state.view)); } catch { /* אחסון חסום */ }
}

// ───────────── תבניות נגינה ─────────────
// התבנית שמורה כתווים. האודיו שלה נוצר כאן ברקע בכל שינוי, ומוחלף במקורות תחת מזהה קבוע.

const signatures = new Map<string, string>(), rendered = new Map<string, Source>();
let patternTimer: ReturnType<typeof setTimeout> | undefined, patternJobs: Promise<unknown> = Promise.resolve(), patternCount = 0;
const signature = (p: Pattern, project: Project) => JSON.stringify([project.bpm, project.beats, p.bars, p.swing, p.channels.map(({ id: _id, name: _name, ...rest }) => rest)]);

const samples = new Map<string, Promise<Source | undefined>>();
export function loadSample(id: string): Promise<Source | undefined> {
  const known = state.sources.get(id);
  if (known) return Promise.resolve(known);
  let promise = samples.get(id);
  if (!promise) { promise = db.loadSource(id); samples.set(id, promise); }
  return promise;
}
const sampleBuffer = async (id: string) => { const source = await loadSample(id); return source && sourceBuffer(source); };

let checked: Project | null = null;
function queuePatterns() {
  if (typeof OfflineAudioContext === "undefined") return;
  const { project } = state, unchanged = checked && signatures.size >= project.patterns.length && checked.patterns === project.patterns && checked.bpm === project.bpm && checked.beats === project.beats;
  checked = project;
  if (unchanged) return;
  if (!state.project.patterns.some((p) => signatures.get(p.id) !== signature(p, state.project))) return;
  clearTimeout(patternTimer);
  patternTimer = setTimeout(renderPatterns, 90);
}
function renderPatterns() {
  clearTimeout(patternTimer);
  const { project } = state;
  for (const pattern of project.patterns) {
    const wanted = signature(pattern, project);
    if (signatures.get(pattern.id) === wanted) continue;
    signatures.set(pattern.id, wanted);
    patternJobs = patternJobs.then(async () => {
      if (signatures.get(pattern.id) !== wanted) return;
      let source = rendered.get(wanted);
      if (!source) {
        const buffer = await renderPattern(pattern, project, sampleBuffer);
        source = { id: `${PATTERN_PREFIX}${pattern.id}#${++patternCount}`, name: pattern.name, kind: "pattern", blob: new Blob(), duration: buffer.duration, tail: PATTERN_TAIL, peaks: peaksOf(buffer), createdAt: Date.now() };
        primeSource(source.id, buffer); rendered.set(wanted, source);
        if (rendered.size > 40) { const oldest = rendered.keys().next().value!; if (![...signatures.values()].includes(oldest)) rendered.delete(oldest); }
      }
      if (signatures.get(pattern.id) === wanted) setStudio({ sources: new Map(state.sources).set(PATTERN_PREFIX + pattern.id, source) });
    }).catch((error) => { signatures.delete(pattern.id); console.error("[VoiceMaster][pattern]", error); });
  }
}
/** מסתיים כשכל התבניות מעודכנות. נקרא לפני השמעה וייצוא. */
export async function patternsReady(): Promise<void> {
  if (typeof OfflineAudioContext === "undefined") return;
  renderPatterns();
  await patternJobs;
}
export const patternById = (id: string | null) => state.project.patterns.find((p) => p.id === id);
export const activePattern = () => patternById(state.activePattern) ?? state.project.patterns[0];

export function addPattern(pattern: Pattern = makePattern(`תבנית ${state.project.patterns.length + 1}`)): Pattern {
  commit("תבנית חדשה", (p) => ({ ...p, patterns: [...p.patterns, pattern] }));
  setStudio({ activePattern: pattern.id, activeChannel: pattern.channels[0]?.id ?? null });
  return pattern;
}
export function removePattern(id: string) {
  commit("מחיקת תבנית", (p) => ({ ...p, patterns: p.patterns.filter((x) => x.id !== id), clips: p.clips.filter((c) => patternIdOf(c) !== id) }));
  if (state.activePattern === id) setStudio({ activePattern: state.project.patterns[0]?.id ?? null, activeChannel: null });
}
/** מציב תבנית על הציר, כמה פעמים ברצף. */
export function placePattern(id: string, options: { start?: number; trackId?: string; repeat?: number } = {}): Clip[] {
  const pattern = patternById(id);
  if (!pattern) throw new Error("התבנית לא נמצאה.");
  let project = state.project;
  const length = patternSeconds(pattern, project), sourceId = PATTERN_PREFIX + id, repeat = Math.max(1, Math.min(200, Math.round(options.repeat ?? 1)));
  const mine = project.clips.filter((c) => c.sourceId === sourceId), last = mine[mine.length - 1];
  const start = Math.max(0, options.start ?? (last ? Math.max(...mine.map(clipEnd)) : 0)), end = start + length * repeat;
  const free = (trackId: string) => !project.clips.some((c) => c.trackId === trackId && c.start < end - 0.01 && clipEnd(c) > start + 0.01);
  let trackId = project.tracks.find((t) => t.id === options.trackId)?.id ?? (last && free(last.trackId) ? last.trackId : project.tracks.find((t) => t.role === "music" && free(t.id))?.id);
  if (!trackId) { const track = edits.makeTrack("music", project, pattern.name); project = { ...project, tracks: [...project.tracks, track] }; trackId = track.id; }
  const clips = Array.from({ length: repeat }, (_, i): Clip => ({
    id: edits.newId(), trackId, sourceId, name: pattern.name, kind: "pattern", start: start + i * length, offset: 0, length,
    speed: 1, keepPitch: false, pitch: 0, gain: 1, fadeIn: 0, fadeOut: 0, muted: false, effects: [],
  }));
  commit(`הוספת ${pattern.name}`, () => ({ ...project, clips: [...project.clips, ...clips] }));
  select(clips.map((c) => c.id));
  return clips;
}
/** מנתק קליפ מהתבנית המשותפת, כדי לשנות רק אותו. */
export function makeUnique(clipId: string) {
  const clip = clipById(clipId), pattern = clip && patternById(patternIdOf(clip));
  if (!clip || !pattern) throw new Error("הקליפ אינו תבנית.");
  const copy: Pattern = { ...pattern, id: edits.newId(), name: `${pattern.name} (וריאציה)`, channels: pattern.channels.map((c) => ({ ...c, id: edits.newId() })) };
  commit("וריאציה חדשה", (p) => ({ ...edits.mapClips(p, [clipId], (c) => ({ ...c, sourceId: PATTERN_PREFIX + copy.id, name: copy.name })), patterns: [...p.patterns, copy] }));
  setStudio({ activePattern: copy.id, activeChannel: copy.channels[0]?.id ?? null });
}
const historyFlags = () => ({ canUndo: undoStack[undoStack.length - 1]?.label ?? null, canRedo: redoStack[redoStack.length - 1]?.label ?? null });

// ───────────── שמירה אוטומטית ─────────────

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let pendingSave: Promise<void> = Promise.resolve();
const LAST_PROJECT = "voicemaster_last_project";

function queueSave() {
  if (!state.ready) return;
  clearTimeout(saveTimer);
  if (state.save !== "saving") setStudio({ save: "saving" });
  saveTimer = setTimeout(() => void flushSave(), 700);
}
export function flushSave(): Promise<void> {
  clearTimeout(saveTimer);
  const { project } = state;
  pendingSave = pendingSave.then(async () => {
    try {
      await db.saveProject(project);
      try { localStorage.setItem(`${LAST_PROJECT}:${project.ownerId}`, project.id); } catch { /* הפרויקט עצמו נשמר */ }
      tabs?.postMessage(project.id);
      if (state.project === project) setStudio({ save: "saved" });
    } catch (error) {
      console.error("[VoiceMaster][studio] save failed", error);
      setStudio({ save: "error" });
    }
  });
  return pendingSave;
}
// אותו פרויקט פתוח בשתי לשוניות: הלשונית שאינה באמצע עריכה טוענת את הגרסה שנשמרה, במקום לדרוס אותה אחר כך.
const tabs = typeof window !== "undefined" && "BroadcastChannel" in window ? new BroadcastChannel("voicemaster_studio") : null;
tabs?.addEventListener("message", ({ data }) => {
  if (data !== state.project.id || !state.ready || state.save !== "saved" || gesture) return;
  void db.allProjects().then((all) => { const fresh = all.find((p) => p.id === data); if (fresh && fresh.id === state.project.id && fresh.updatedAt > state.project.updatedAt && state.save === "saved") return activate(fresh); }).catch(() => undefined);
});
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => { if (state.save === "saving") void flushSave(); });
}

// ───────────── היסטוריה ─────────────

const HISTORY_LIMIT = 100;
function apply(project: Project) {
  const ids = new Set(project.clips.map((c) => c.id));
  setStudio({
    project: { ...project, updatedAt: Date.now() },
    selection: state.selection.every((id) => ids.has(id)) ? state.selection : state.selection.filter((id) => ids.has(id)),
    selectedTrack: project.tracks.some((t) => t.id === state.selectedTrack) ? state.selectedTrack : null,
    activePattern: project.patterns.some((p) => p.id === state.activePattern) ? state.activePattern : project.patterns[0]?.id ?? null,
  });
  queueSave();
}
/** עריכה עם צעד ביטול. */
export function commit(label: string, change: (project: Project) => Project) {
  const before = state.project, after = change(before);
  if (after === before) return;
  if (projectEnd(after) > MAX_PROJECT_SECONDS) throw new Error("הפרויקט מוגבל לשש שעות, שהן הגודל המרבי של קובץ WAV אחד.");
  undoStack = [...undoStack.slice(-HISTORY_LIMIT + 1), { label, project: before }];
  redoStack = [];
  apply(after);
  setStudio(historyFlags());
}
/** גרירה והזזת מחוון: צעד ביטול אחד לכל המחווה. */
export function beginGesture(label: string) { gesture ??= { label, project: state.project }; }
export function gestureUpdate(change: (project: Project) => Project) { apply(change(gesture ? gesture.project : state.project)); }
export function endGesture() {
  const entry = gesture;
  gesture = null;
  if (!entry || entry.project.clips === state.project.clips && entry.project.tracks === state.project.tracks && entry.project.master === state.project.master && entry.project.patterns === state.project.patterns && entry.project.bpm === state.project.bpm && entry.project.markers === state.project.markers) return;
  undoStack = [...undoStack.slice(-HISTORY_LIMIT + 1), entry];
  redoStack = [];
  setStudio(historyFlags());
}
export function cancelGesture() { if (gesture) { const { project } = gesture; gesture = null; apply(project); } }

function step(from: Entry[], to: Entry[]): boolean {
  const entry = from.pop();
  if (!entry) return false;
  to.push({ label: entry.label, project: state.project });
  // שם הפרויקט אינו חלק מהיסטוריית העריכה.
  apply({ ...entry.project, name: state.project.name });
  setStudio(historyFlags());
  return true;
}
export const undo = () => step(undoStack, redoStack);
export const redo = () => step(redoStack, undoStack);

// ───────────── פרויקטים ─────────────

let openToken = 0;
async function activate(raw: Project) {
  const project = edits.upgradeProject(raw);
  const token = ++openToken, sources = new Map<string, Source>();
  const patterns = new Set(project.patterns.map((p) => PATTERN_PREFIX + p.id)), alive = (c: Clip) => (patternIdOf(c) ? patterns.has(c.sourceId) : sources.has(c.sourceId));
  for (const id of new Set(project.clips.filter((c) => !patternIdOf(c)).map((c) => c.sourceId))) {
    const source = await db.loadSource(id);
    if (source) sources.set(id, source);
  }
  if (token !== openToken) return;
  const missing = project.clips.filter((c) => !alive(c)).length;
  undoStack = []; redoStack = []; gesture = null; signatures.clear();
  rendered.clear(); samples.clear(); releaseSources(new Set(sources.keys()));
  setStudio({
    ready: true, sources, selection: [], selectedTrack: null, range: null, save: "saved", ...historyFlags(),
    project: missing ? { ...project, clips: project.clips.filter(alive) } : project,
    activePattern: project.patterns[0]?.id ?? null, activeChannel: project.patterns[0]?.channels[0]?.id ?? null,
  });
  if (missing) console.warn(`[VoiceMaster][studio] ${missing} clips lost their audio`);
}

let owner: string | null = null;
let opening: Promise<void> = Promise.resolve();
/** פותח את הפרויקט האחרון של המשתמש. נקרא כשההתחברות ידועה. */
export function openStudio(ownerId: string): Promise<void> {
  if (owner === ownerId) return opening;
  const first = owner === null;
  owner = ownerId;
  opening = opening.then(async () => {
    try {
      if (!first && state.save === "saving") await flushSave();
      if (ownerId !== LOCAL_OWNER) await db.adoptProjects(LOCAL_OWNER, ownerId);
      const mine = (await db.allProjects()).filter((p) => p.ownerId === ownerId).sort((a, b) => b.updatedAt - a.updatedAt);
      const last = localStorage.getItem(`${LAST_PROJECT}:${ownerId}`);
      await activate(mine.find((p) => p.id === last) ?? mine[0] ?? edits.makeProject(ownerId));
      if (first) void db.collectGarbage().catch(() => undefined);
    } catch (error) {
      console.error("[VoiceMaster][studio] open failed", error);
      setStudio({ ready: true, project: { ...state.project, ownerId }, save: "error" });
    }
  });
  return opening;
}
export async function listProjects(): Promise<Project[]> {
  await pendingSave;
  const ownerId = state.project.ownerId;
  return (await db.allProjects()).filter((p) => p.ownerId === ownerId).sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function createProject(name?: string) {
  if (state.save === "saving") await flushSave();
  await activate(edits.makeProject(state.project.ownerId, name?.trim() || "פרויקט חדש"));
  queueSave();
}
export async function openProject(id: string) {
  if (state.save === "saving") await flushSave();
  const project = (await db.allProjects()).find((p) => p.id === id && p.ownerId === state.project.ownerId);
  if (!project) throw new Error("הפרויקט לא נמצא.");
  await activate(project);
  await flushSave();
}
export async function duplicateProject() {
  await activate({ ...state.project, id: edits.newId(), name: `${state.project.name} (עותק)`, createdAt: Date.now() });
  await flushSave();
}
export async function removeProject(id: string) {
  await db.deleteProject(id);
  if (id !== state.project.id) return;
  const [next] = await listProjects();
  await activate(next ?? edits.makeProject(state.project.ownerId));
}
export function renameProject(name: string) {
  if (!name.trim() || name === state.project.name) return;
  setStudio({ project: { ...state.project, name: name.trim(), updatedAt: Date.now() } });
  queueSave();
}

// ───────────── הוספת אודיו ─────────────

export async function addSource(input: { blob: Blob; name: string; kind: ClipKind; origin?: string }): Promise<Source> {
  await opening;
  const same = [...state.sources.values()].find((s) => s.blob.size > 0 && (input.origin ? s.origin === input.origin : s.name === input.name && s.kind === input.kind && s.blob.size === input.blob.size));
  // אותו קובץ נשמר פעם אחת בלבד, גם אם מוסיפים אותו לציר כמה פעמים.
  if (same && (input.origin || await sameBytes(same.blob, input.blob))) return same;
  // קובץ ארוך נסרק בחלקים ואינו מפוענח כולו לזיכרון.
  const reader = input.blob.size > 2_000_000 ? await longReader(input.blob) : null, long = !!reader && reader.duration > LONG_SECONDS;
  if (reader && reader.duration > MAX_PROJECT_SECONDS) throw new Error("אפשר להוסיף קובץ של עד שש שעות.");
  if (!long && input.blob.size > 400_000_000) throw new Error("הדפדפן הזה אינו יודע לקרוא את הקובץ בחלקים, והוא גדול מדי לטעינה מלאה. נסו בגרסה עדכנית של Chrome או Edge.");
  const buffer = long ? null : await decodeBlob(input.blob), duration = buffer?.duration ?? reader!.duration;
  if (duration < MIN_SOURCE) throw new Error("קובץ השמע קצר מדי או ריק.");
  if (duration > MAX_PROJECT_SECONDS) throw new Error("אפשר להוסיף קובץ של עד שש שעות.");
  const scan = async () => { const label = "קורא את הקובץ", free = !state.busy; try { return await reader!.peaks(PEAK_RATE, (f) => { if (free) setStudio({ busy: `${label} ${Math.round(f * 100)}%` }); }); } finally { if (free) setStudio({ busy: null }); } };
  const source: Source = { ...input, id: edits.newId(), duration, peaks: buffer ? peaksOf(buffer) : await scan(), createdAt: Date.now() };
  if (buffer) primeSource(source.id, buffer);
  try { await db.saveSource(source); } catch (error) { throw new Error(storageMessage(error)); }
  setStudio({ sources: new Map(state.sources).set(source.id, source) });
  return source;
}
const MIN_SOURCE = 0.03;
async function sameBytes(a: Blob, b: Blob): Promise<boolean> {
  if (a.size !== b.size) return false;
  for (let at = 0; at < a.size; at += 4_000_000) {
    const [x, y] = (await Promise.all([a.slice(at, at + 4_000_000).arrayBuffer(), b.slice(at, at + 4_000_000).arrayBuffer()])).map((v) => new Uint8Array(v));
    if (!x.every((v, i) => v === y[i])) return false;
  }
  return true;
}
/** מוסיף הקלטה מהספרייה, ואם היא כבר על הציר רק מסמן אותה, כדי לא ליצור עותק כפול. */
export async function openInStudio(track: { id: string; blob: Blob; title: string; kind: ClipKind }): Promise<{ clip: Clip; existed: boolean }> {
  await opening;
  const origin = `track:${track.id}`, source = [...state.sources.values()].find((s) => s.origin === origin), clip = source && state.project.clips.find((c) => c.sourceId === source.id);
  if (clip) { select([clip.id]); return { clip, existed: true }; }
  return { clip: await addAudio({ blob: track.blob, name: track.title, kind: track.kind, origin }), existed: false };
}

export const roleOf = (kind: ClipKind): TrackRole =>
  kind === "music" || kind === "pattern" ? "music" : kind === "effect" ? "effect" : kind === "narration" || kind === "podcast" || kind === "story" || kind === "recording" ? "voice" : "audio";

const overlaps = (project: Project, trackId: string, start: number, end: number) =>
  project.clips.some((c) => c.trackId === trackId && c.start < end - 0.01 && clipEnd(c) > start + 0.01);

export interface PlaceOptions { trackId?: string; start?: number; label?: string; /** דילוג על תחילת המקור */ offset?: number; /** ערוץ חדש בשם הזה, גם כשיש ערוץ מתאים */ newTrack?: string }
/** מציב מקור על הציר. בלי ערוץ מפורש נבחר ערוץ מתאים, ובלי זמן: אחרי הקליפ האחרון בערוץ. */
export function placeSource(source: Source, options: PlaceOptions = {}): Clip {
  let project = state.project, trackId = options.trackId && project.tracks.some((t) => t.id === options.trackId) ? options.trackId : undefined;
  const role = roleOf(source.kind);
  if (options.newTrack) { const track = edits.makeTrack(role, project, options.newTrack.slice(0, 60)); project = { ...project, tracks: [...project.tracks, track] }; trackId = track.id; }
  if (!trackId) {
    const fits = project.tracks.filter((t) => t.role === role);
    const free = options.start === undefined ? fits[0] : fits.find((t) => !overlaps(project, t.id, options.start!, options.start! + source.duration));
    if (free) trackId = free.id;
    else { const track = edits.makeTrack(role, project); project = { ...project, tracks: [...project.tracks, track] }; trackId = track.id; }
  }
  const end = project.clips.filter((c) => c.trackId === trackId).reduce((max, c) => Math.max(max, clipEnd(c)), 0);
  const offset = Math.min(Math.max(0, options.offset ?? 0), Math.max(0, source.duration - 0.05));
  const clip: Clip = {
    id: edits.newId(), trackId, sourceId: source.id, name: source.name, kind: source.kind, start: Math.max(0, options.start ?? end), offset, length: source.duration - offset,
    speed: 1, keepPitch: true, pitch: 0, gain: 1, fadeIn: 0, fadeOut: 0, muted: false, effects: [],
  };
  commit(options.label ?? `הוספת ${source.name}`, () => ({ ...project, clips: [...project.clips, clip] }));
  setStudio({ selection: [clip.id], selectedTrack: clip.trackId });
  return clip;
}
export async function addAudio(input: { blob: Blob; name: string; kind: ClipKind; origin?: string }, options?: PlaceOptions): Promise<Clip> {
  return placeSource(await addSource(input), options);
}

// ───────────── פעולות ─────────────

export const clipById = (id: string) => state.project.clips.find((c) => c.id === id);
export const selectedClips = () => state.project.clips.filter((c) => state.selection.includes(c.id));
export const select = (ids: string[]) => setStudio({ selection: ids, selectedTrack: ids.length ? clipById(ids[ids.length - 1])?.trackId ?? state.selectedTrack : state.selectedTrack });

export function updateClips(ids: string[], patch: Partial<Clip> | ((clip: Clip) => Partial<Clip>), label = "עדכון קליפ") {
  commit(label, (p) => edits.mapClips(p, ids, (c) => ({ ...c, ...(typeof patch === "function" ? patch(c) : patch) })));
}
export const updateTrack = (id: string, patch: Partial<StudioTrack>, label = "עדכון ערוץ") => commit(label, (p) => edits.mapTrack(p, id, patch));

export function addTrack(role: TrackRole = "audio", name?: string): StudioTrack {
  const track = edits.makeTrack(role, state.project, name);
  commit("הוספת ערוץ", (p) => ({ ...p, tracks: [...p.tracks, track] }));
  setStudio({ selectedTrack: track.id });
  return track;
}
export const removeTrack = (id: string) => commit("מחיקת ערוץ", (p) => ({ ...p, tracks: p.tracks.filter((t) => t.id !== id), clips: p.clips.filter((c) => c.trackId !== id) }));
export const moveTrack = (id: string, by: number) => commit("הזזת ערוץ", (p) => {
  const from = p.tracks.findIndex((t) => t.id === id), to = Math.max(0, Math.min(p.tracks.length - 1, from + by));
  if (from < 0 || from === to) return p;
  const tracks = [...p.tracks]; tracks.splice(to, 0, ...tracks.splice(from, 1));
  return { ...p, tracks };
});

/** מפצל בנקודת זמן. בלי בחירה מפצל את כל הקליפים שמתחת לסמן. */
export function split(time: number, ids: string[] = state.selection): number {
  const hit = (list: Clip[]) => list.filter((c) => time > c.start && time < clipEnd(c)).map((c) => c.id);
  const chosen = hit(state.project.clips.filter((c) => ids.includes(c.id)));
  const targets = chosen.length ? chosen : hit(state.project.clips);
  let right: string[] = [];
  commit("פיצול", (p) => { const result = edits.splitAt(p, time, targets); right = result.right; return right.length ? result.project : p; });
  if (right.length) select(right);
  return right.length;
}
export function removeSelected(ripple = false) {
  const { range, selection } = state;
  if (selection.length) commit(ripple ? "מחיקה וצמצום" : "מחיקה", (p) => edits.removeClips(p, selection, ripple));
  else if (range) { commit("מחיקת טווח", (p) => edits.deleteRange(p, range.start, range.end, range.trackId, ripple)); setStudio({ range: null }); }
}
export function copy() { const clips = selectedClips(); if (clips.length) setStudio({ clipboard: clips }); return clips.length; }
export function paste(time: number) {
  const { clipboard, project } = state;
  if (!clipboard.length) return;
  const base = Math.min(...clipboard.map((c) => c.start)), fallback = project.tracks[0]?.id;
  if (!fallback) return;
  const clips = clipboard.filter((c) => state.sources.has(c.sourceId)).map((c) => ({ ...c, id: edits.newId(), start: time + c.start - base, trackId: project.tracks.some((t) => t.id === c.trackId) ? c.trackId : fallback }));
  commit("הדבקה", (p) => ({ ...p, clips: [...p.clips, ...clips] }));
  select(clips.map((c) => c.id));
}
export function duplicate(ids: string[] = state.selection): Clip[] {
  const clips = state.project.clips.filter((c) => ids.includes(c.id));
  if (!clips.length) return [];
  const span = Math.max(...clips.map(clipEnd)) - Math.min(...clips.map((c) => c.start));
  const copies = clips.map((c) => ({ ...c, id: edits.newId(), start: c.start + span }));
  commit("שכפול", (p) => ({ ...p, clips: [...p.clips, ...copies] }));
  select(copies.map((c) => c.id));
  return copies;
}

/** מריץ פעולה ממושכת עם חיווי, ומונע הפעלה כפולה. */
export async function busy<T>(label: string, task: () => Promise<T>): Promise<T> {
  if (state.busy) throw new Error(`פעולה אחרת עדיין רצה: ${state.busy}`);
  setStudio({ busy: label });
  try { return await task(); } finally { setStudio({ busy: null }); }
}

async function renderClips(ids: string[]) {
  const clips = state.project.clips.filter((c) => ids.includes(c.id));
  if (!clips.length) throw new Error("לא נבחרו קליפים.");
  await patternsReady();
  const start = Math.min(...clips.map((c) => c.start));
  const { blob } = await renderFile({ ...state.project, clips: clips.map((c) => ({ ...c, start: c.start - start })) }, state.sources, { dry: true, format: "wav" });
  return { clips, start, blob };
}
/** ממזג קליפים (כולל האפקטים שלהם) לקליפ אחד. המקור נשמר וניתן לביטול. */
export const merge = (ids: string[] = state.selection) => busy("ממזג קליפים", async () => {
  const { clips, start, blob } = await renderClips(ids);
  const first = [...clips].sort((a, b) => a.start - b.start)[0];
  const source = await addSource({ blob, name: clips.length > 1 ? `${first.name} (ממוזג)` : first.name, kind: first.kind === "pattern" ? "music" : first.kind });
  const merged: Clip = { ...first, id: edits.newId(), sourceId: source.id, name: source.name, kind: source.kind, start, offset: 0, length: source.duration, speed: 1, pitch: 0, gain: 1, fadeIn: 0, fadeOut: 0, effects: [], muted: false };
  commit("מיזוג", (p) => ({ ...p, clips: [...p.clips.filter((c) => !ids.includes(c.id)), merged] }));
  select([merged.id]);
  return merged;
});

export const normalize = (ids: string[] = state.selection, targetDb = -18) => busy("מאזן עוצמה", async () => {
  const gains = new Map<string, number>();
  for (const clip of state.project.clips.filter((c) => ids.includes(c.id))) {
    const source = state.sources.get(clip.sourceId);
    if (!source) continue;
    // בקטע ארוך נמדדות עשר דגימות של 20 שניות לאורכו, במקום לפענח הכול.
    const spots = clip.length > LONG_SECONDS ? Array.from({ length: 10 }, (_, i) => clip.offset + ((clip.length - 20) * i) / 9) : [clip.offset], length = spots.length > 1 ? 20 : clip.length, parts: Float32Array[][] = [];
    for (const from of spots) parts.push(await sourceRange(source, from, from + length));
    const joined = parts[0].map((_, c) => { const out = new Float32Array(parts.reduce((n, p) => n + p[c].length, 0)); let at = 0; for (const p of parts) { out.set(p[c], at); at += p[c].length; } return out; });
    gains.set(clip.id, loudnessGain(joined, RATE, targetDb));
  }
  if (!gains.size) throw new Error("לא נבחרו קליפים.");
  updateClips([...gains.keys()], (c) => ({ gain: Math.min(8, gains.get(c.id)!) }), "איזון עוצמה");
  return gains.size;
});

/** מסיר שקטים ארוכים ומשאיר הפסקה טבעית. מחזיר כמה שניות נחסכו. */
export function removeSilence(ids: string[] = state.selection, minGap = 0.6, keep = 0.15): number {
  const before = state.project.clips.filter((c) => ids.includes(c.id)).reduce((sum, c) => sum + clipDuration(c), 0);
  let saved = 0;
  commit("הסרת שקטים", (project) => {
    let next = project, changed = false;
    for (const id of ids) {
      const clip = next.clips.find((c) => c.id === id), source = clip && state.sources.get(clip.sourceId);
      if (!clip || !source) continue;
      const slice = source.peaks.subarray(Math.floor(clip.offset * PEAK_RATE), Math.ceil((clip.offset + clip.length) * PEAK_RATE));
      const regions = activeRegions(slice, PEAK_RATE, { minGap: Math.max(0.05, minGap - 2 * keep) * clip.speed, pad: keep * clip.speed, minLength: 0.05 })
        .map(([a, b]): [number, number] => [a, Math.min(b, clip.length)]);
      const total = regions.reduce((sum, [a, b]) => sum + b - a, 0);
      if (!regions.length || clip.length - total < 0.05) continue;
      saved += (clip.length - total) / clip.speed; changed = true;
      next = edits.replaceWithRegions(next, id, regions);
    }
    return changed ? next : project;
  });
  return before ? saved : 0;
}

/** מפצל קליפים באמצע כל הפסקה ארוכה, למשל כדי לערוך משפט משפט. מחזיר כמה חיתוכים נעשו. */
export function splitBySilence(ids: string[] = state.selection, minGap = 0.45): number {
  const cuts: Array<[string, number]> = [];
  for (const clip of state.project.clips.filter((c) => ids.includes(c.id))) {
    const source = state.sources.get(clip.sourceId);
    if (!source) continue;
    const slice = source.peaks.subarray(Math.floor(clip.offset * PEAK_RATE), Math.ceil((clip.offset + clip.length) * PEAK_RATE)), regions = activeRegions(slice, PEAK_RATE, { minGap: minGap * clip.speed, pad: 0, minLength: 0.05 });
    regions.slice(1).forEach(([from], i) => cuts.push([clip.id, clip.start + (regions[i][1] + from) / 2 / clip.speed]));
  }
  if (!cuts.length) return 0;
  let made: string[] = [];
  commit("פיצול לפי הפסקות", (project) => {
    // מהסוף להתחלה: החלק השמאלי שומר על המזהה, ולכן החיתוכים הבאים עדיין מוצאים אותו.
    let next = project;
    for (const [id, time] of [...cuts].sort((a, b) => b[1] - a[1])) { const result = edits.splitAt(next, time, [id]); next = result.project; made = [...made, ...result.right]; }
    return next;
  });
  select([...new Set([...cuts.map(([id]) => id), ...made])]);
  return made.length;
}

export function fitToProject(id: string, end?: number) {
  const clip = clipById(id), source = clip && state.sources.get(clip.sourceId);
  if (!clip || !source) throw new Error("הקליפ לא נמצא.");
  const target = end ?? Math.max(0, ...state.project.clips.filter((c) => c.kind !== "music" && c.id !== id).map(clipEnd)) + 1.5;
  if (target <= clip.start + 0.5) throw new Error("אין קריינות להתאים אליה את המוזיקה.");
  commit("התאמת אורך מוזיקה", (p) => edits.fitClip(p, id, target, usableDuration(source)));
}
export const crossfadeClips = (ids: string[] = state.selection, seconds = 0.6) => commit("מעבר הדרגתי", (p) => edits.crossfade(p, ids, seconds));
export const renderMix = (format: ExportFormat, range?: { start: number; end: number } | null, onProgress?: (message: string, fraction: number) => void) => busy("מעבד את המיקס", async () => { await patternsReady(); return renderFile(state.project, state.sources, { range, format, onProgress }); });

/** מעבד כל ערוץ לקובץ נפרד, כולל האפקטים שלו ובלי עיבודי המאסטר. */
export const renderStems = (format: ExportFormat, onTrack?: (name: string) => void) => busy("מעבד ערוצים", async () => {
  await patternsReady();
  const { project, sources } = state, used = project.tracks.filter((t) => !t.mute && project.clips.some((c) => c.trackId === t.id && !c.muted));
  if (!used.length) throw new Error("אין ערוצים עם אודיו.");
  const stems: Array<{ name: string; blob: Blob }> = [], end = projectEnd(project);
  for (const track of used) {
    onTrack?.(track.name);
    const only: Project = { ...project, master: { volume: 1, limiter: false, effects: [] }, tracks: project.tracks.map((t) => ({ ...t, solo: false, mute: t.mute || (t.id !== track.id && (t.role !== "voice" || !track.duck)), volume: t.id === track.id ? t.volume : 0, reverb: t.id === track.id ? t.reverb : 0 })) };
    stems.push({ name: track.name, blob: (await renderFile(only, sources, { range: { start: 0, end }, format, onProgress: (message) => onTrack?.(`${track.name}, ${message}`) })).blob });
  }
  return stems;
});

// ───────────── סמנים ─────────────
export function addMarker(time: number, name?: string) {
  const marker = { id: edits.newId(), time: Math.max(0, time), name: name?.trim() || `סמן ${state.project.markers.length + 1}` };
  commit("הוספת סמן", (p) => ({ ...p, markers: [...p.markers, marker].sort((a, b) => a.time - b.time) }));
  return marker;
}
export const removeMarker = (id: string) => commit("מחיקת סמן", (p) => ({ ...p, markers: p.markers.filter((m) => m.id !== id) }));

/** פותח פרויקט שיובא מקובץ, כעותק חדש. */
export async function importProject(raw: Project, sources: Source[]) {
  if (state.save === "saving") await flushSave();
  const ids = new Map(sources.map((s) => [s.id, edits.newId()]));
  for (const source of sources) await db.saveSource({ ...source, id: ids.get(source.id)! });
  const swap = (id: string) => ids.get(id) ?? id;
  await activate({ ...raw, id: edits.newId(), ownerId: state.project.ownerId, createdAt: Date.now(), updatedAt: Date.now(),
    clips: raw.clips.map((c) => ({ ...c, sourceId: swap(c.sourceId) })), patterns: (raw.patterns ?? []).map((p) => ({ ...p, channels: p.channels.map((c) => (c.sampleId ? { ...c, sampleId: swap(c.sampleId) } : c)) })) });
  await flushSave();
}
