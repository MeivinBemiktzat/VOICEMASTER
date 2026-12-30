/** סיפורים: מבנה, שמירה, כתיבה בעזרת AI והפקה לקובץ אחד או לפרויקט באולפן. */
import { useSyncExternalStore } from "react";
import type { SpeechOptions, SpeechProgress, SpeechResult } from "./speechPipeline";
import type { ApiCallOptions, VoiceOption } from "./types";
import type { RequestOptions } from "./geminiClient";
import { geminiJsonCall } from "./gemini";
import { narrate, planSpeech, providerOf, type Plan } from "./speech";
import { findSound, loadSounds, soundBlob, type Sound } from "./soundLibrary";
import { LOCAL_OWNER } from "./localTracks";
import { permit } from "./permit";

export interface StoryCharacter { id: string; name: string; /** מי זה ומה התפקיד בעלילה */ role: string; voice: string; /** איך הדמות מדברת, בכל השורות שלה */ style: string; gender: "male" | "female" | "neutral" }
export type StoryLine =
  | { id: string; kind: "speech"; who: string; text: string; /** איך לומר את השורה הזו בלבד */ style?: string }
  | { id: string; kind: "sound"; sound: string; name: string; /** נשמע ברקע, והסיפור ממשיך מעליו */ under: boolean; volume: number }
  | { id: string; kind: "pause"; seconds: number };
export interface Story { id: string; title: string; idea: string; genre: string; audience: string; characters: StoryCharacter[]; lines: StoryLine[]; music: { sound: string; name: string; volume: number } | null; /** השהיה בין שורות, בשניות */ gap: number; updatedAt: number; track?: string }

export const GENRES = ["הרפתקה", "סיפור לפני השינה", "מתח ותעלומה", "משל ונמשל", "סיפור היסטורי", "הומור", "חברות ועזרה לזולת", "טבע ומדע", "חיי היום-יום"];
export const AUDIENCES = ["ילדים עד גיל 6", "ילדים בגיל 7 עד 12", "נוער", "כל המשפחה", "מבוגרים"];
export const NARRATOR = "המספר", MAX_LINES = 400, MAX_CHARACTERS = 20;
export const newId = () => crypto.randomUUID();

// ───────────── שמירה ─────────────
const listeners = new Set<() => void>(), keyOf = (owner: string) => `voicemaster_stories_${owner}`, CURRENT = "voicemaster_story_open";
let owner = LOCAL_OWNER, state: { stories: Story[]; current: string | null } = { stories: [], current: null };
const num = (v: unknown, min: number, max: number, fallback: number) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.min(max, Math.max(min, Number(v))) : fallback), str = (v: unknown, max: number) => (typeof v === "string" ? v : "").slice(0, max);
/** מתקן נתון ישן או פגום, כך שסיפור אחד לא יפיל את העמוד. */
export function cleanStory(raw: any): Story | null {
  if (!raw || typeof raw.id !== "string" || !Array.isArray(raw.characters) || !Array.isArray(raw.lines)) return null;
  const characters = raw.characters.filter((c: any) => typeof c?.id === "string").slice(0, MAX_CHARACTERS).map((c: any): StoryCharacter => ({ id: c.id, name: str(c.name, 40) || "דמות", role: str(c.role, 300), voice: str(c.voice, 120), style: str(c.style, 300), gender: ["male", "female"].includes(c.gender) ? c.gender : "neutral" })), ids = new Set(characters.map((c: StoryCharacter) => c.id));
  const lines = raw.lines.slice(0, MAX_LINES).flatMap((l: any): StoryLine[] => {
    const id = typeof l?.id === "string" ? l.id : newId();
    if (l?.kind === "sound" && typeof l.sound === "string") return [{ id, kind: "sound", sound: l.sound, name: str(l.name, 80), under: !!l.under, volume: num(l.volume, 0, 1.5, 0.8) }];
    if (l?.kind === "pause") return [{ id, kind: "pause", seconds: num(l.seconds, 0.1, 10, 1) }];
    return l?.kind === "speech" && ids.has(l.who) ? [{ id, kind: "speech", who: l.who, text: str(l.text, 6000), ...(l.style ? { style: str(l.style, 200) } : {}) }] : [];
  });
  return { id: raw.id, title: str(raw.title, 100) || "סיפור חדש", idea: str(raw.idea, 3000), genre: str(raw.genre, 60), audience: str(raw.audience, 60), characters, lines, music: raw.music && typeof raw.music.sound === "string" ? { sound: raw.music.sound, name: str(raw.music.name, 80), volume: num(raw.music.volume, 0, 1, 0.4) } : null, gap: num(raw.gap, 0, 3, 0.45), updatedAt: num(raw.updatedAt, 0, Number.MAX_SAFE_INTEGER, Date.now()), ...(typeof raw.track === "string" ? { track: raw.track } : {}) };
}
const read = (who: string): Story[] => { try { const v = JSON.parse(localStorage.getItem(keyOf(who)) || "[]"); return Array.isArray(v) ? v.map(cleanStory).filter((s): s is Story => !!s) : []; } catch { return []; } };
function commit(next: typeof state) {
  state = next;
  try { localStorage.setItem(keyOf(owner), JSON.stringify(state.stories)); if (state.current) localStorage.setItem(CURRENT, state.current); } catch { throw new Error("אין מקום פנוי בדפדפן לשמירת הסיפור. מחקו סיפורים ישנים."); } finally { listeners.forEach((l) => l()); }
}
/** הסיפורים של החשבון. מה שנכתב לפני ההתחברות עובר אליו. */
export function openStories(who: string) {
  if (typeof localStorage === "undefined") return;
  owner = who;
  const stories = read(who), local = who === LOCAL_OWNER ? [] : read(LOCAL_OWNER), all = [...stories, ...local.filter((l) => !stories.some((s) => s.id === l.id))].sort((a, b) => b.updatedAt - a.updatedAt), last = localStorage.getItem(CURRENT);
  commit({ stories: all, current: all.find((s) => s.id === last)?.id ?? all[0]?.id ?? null });
  if (local.length) localStorage.removeItem(keyOf(LOCAL_OWNER));
}
export const getStories = () => state;
export const useStories = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, getStories, getStories);
export const currentStory = () => state.stories.find((s) => s.id === state.current) ?? null;
export const selectStory = (id: string) => commit({ ...state, current: id });
export function saveStory(story: Story) { const next = { ...story, updatedAt: Date.now() }; commit({ current: next.id, stories: [next, ...state.stories.filter((s) => s.id !== next.id)] }); return next; }
export function updateStory(id: string, change: (story: Story) => Story) { const found = state.stories.find((s) => s.id === id); if (!found) throw new Error("הסיפור לא נמצא."); const next = { ...change(found), updatedAt: Date.now() }; commit({ ...state, stories: state.stories.map((s) => (s.id === id ? next : s)) }); return next; }
export function removeStory(id: string) { const stories = state.stories.filter((s) => s.id !== id); commit({ stories, current: state.current === id ? stories[0]?.id ?? null : state.current }); }

export function emptyStory(voice: string, title = "סיפור חדש"): Story {
  const narrator: StoryCharacter = { id: newId(), name: NARRATOR, role: "מספר את הסיפור", voice, style: "מספר סיפורים חם, בקצב נינוח", gender: "neutral" };
  return { id: newId(), title, idea: "", genre: GENRES[0], audience: AUDIENCES[3], characters: [narrator], lines: [{ id: newId(), kind: "speech", who: narrator.id, text: "" }], music: null, gap: 0.45, updatedAt: Date.now() };
}

// ───────────── כתיבה בעזרת AI ─────────────
interface Draft { title?: string; characters?: Array<{ name?: string; role?: string; gender?: string; style?: string }>; lines?: Array<{ who?: string; text?: string; style?: string; sound?: string; under?: boolean; pause?: number }> }
const SHAPE = `החזר JSON בלבד במבנה: {"title":"שם קצר","characters":[{"name":"שם","role":"מי זה","gender":"male|female|neutral","style":"איך הדמות מדברת"}],"lines":[{"who":"שם הדמות","text":"מה נאמר","style":"איך לומר, רק כשצריך"},{"sound":"שם צליל מהרשימה","under":true},{"pause":1}]}`;
const RULES = `כללים: עברית תקנית וקולחת. תוכן נקי, מכובד ומתאים לקהל היעד, בלי אלימות גרפית ובלי דמויות אמיתיות. הדמות "${NARRATOR}" מספרת את העלילה, והדמויות אומרות רק את דבריהן בגוף ראשון, בלי "אמר" או "ענתה" בתוך השורה שלהן. כל שורה היא דיבור של דמות אחת, משפט עד חמישה משפטים. שלב הנחיות הגשה בסוגריים מרובעים רק כשהן מוסיפות, למשל [לוחש] או [הפסקה]. צליל מוסיפים רק במקום שבו הוא משרת את העלילה, לכל היותר אחד לכל חמש שורות, ורק מהרשימה. under=true לצליל רקע שהסיפור נמשך מעליו.`;
const STORY_SOUNDS = new Set(["ambience", "nature", "animals", "people", "door", "home", "office", "vehicles", "tools", "phone", "alert", "fx"]);
const soundNames = async () => { const all = await loadSounds().catch(() => [] as Sound[]); return [...new Set(all.filter((s) => STORY_SOUNDS.has(s.cat)).map((s) => s.name))].join(", "); };

/** קול שונה לכל דמות, לפי המין שלה, ובלי לחזור על קול כל עוד יש אחרים. */
export function castVoices(characters: StoryCharacter[], voices: VoiceOption[], narratorVoice: string): StoryCharacter[] {
  const used = new Set(characters.map((c) => c.voice).filter(Boolean)), known = new Set(voices.map((v) => v.id));
  return characters.map((c) => {
    if (c.voice && known.has(c.voice)) return c;
    const fits = voices.filter((v) => (c.gender === "neutral" ? v.gender !== "female" : v.gender === c.gender)), pick = c.name === NARRATOR && !used.has(narratorVoice) && known.has(narratorVoice) ? narratorVoice : (fits.find((v) => !used.has(v.id)) ?? fits[0] ?? voices.find((v) => !used.has(v.id)))?.id ?? narratorVoice;
    used.add(pick);
    return { ...c, voice: pick };
  });
}
async function fromDraft(draft: Draft, base: Story, voices: VoiceOption[], narratorVoice: string): Promise<Story> {
  if (!Array.isArray(draft?.lines) || !draft.lines.length) throw new Error("המודל לא החזיר סיפור. נסו שוב או שנו את הבקשה.");
  const characters: StoryCharacter[] = [], add = (name: string, extra: NonNullable<Draft["characters"]>[number] = {}) => {
    const clean = name.trim().slice(0, 40), known = characters.find((c) => c.name === clean); if (known) return known;
    if (characters.length >= MAX_CHARACTERS) return characters[0];
    const old = base.characters.find((c) => c.name === clean), made: StoryCharacter = { id: old?.id ?? newId(), name: clean || NARRATOR, role: str(extra.role, 300) || old?.role || "", style: str(extra.style, 300) || old?.style || "", gender: extra.gender === "male" || extra.gender === "female" ? extra.gender : old?.gender ?? "neutral", voice: old?.voice ?? "" };
    characters.push(made); return made;
  };
  for (const c of draft.characters ?? []) if (c?.name) add(String(c.name), c);
  const lines: StoryLine[] = [];
  for (const l of draft.lines.slice(0, MAX_LINES)) {
    if (l?.sound) { const s = await findSound(String(l.sound)).catch(() => null); if (s) lines.push({ id: newId(), kind: "sound", sound: s.id, name: s.name, under: l.under !== false, volume: l.under === false ? 0.8 : 0.45 }); }
    else if (l?.pause) lines.push({ id: newId(), kind: "pause", seconds: num(l.pause, 0.2, 6, 1) });
    else if (l?.text) { const who = add(String(l.who || NARRATOR)), text = String(l.text).trim().slice(0, 6000), same = base.lines.find((b) => b.kind === "speech" && b.text === text && b.who === who.id); lines.push({ id: same?.id ?? newId(), kind: "speech", who: who.id, text, ...(l.style ? { style: str(l.style, 200) } : {}) }); }
  }
  const speaking = new Set(lines.flatMap((l) => (l.kind === "speech" ? [l.who] : [])));
  return { ...base, title: str(draft.title, 100).trim() || base.title, characters: castVoices(characters.filter((c) => speaking.has(c.id) || base.characters.some((b) => b.id === c.id)), voices, narratorVoice), lines };
}
export async function writeStory(input: { idea: string; genre: string; audience: string; minutes: number; cast?: number; base?: Story }, voices: VoiceOption[], narratorVoice: string, opts: RequestOptions): Promise<Story> {
  await permit("story");
  const words = Math.round(input.minutes * 165), keep = input.base?.characters.filter((c) => c.name !== NARRATOR && (c.role || c.style)) ?? [];
  const draft = await geminiJsonCall<Draft>(`כתוב סיפור שמע בעברית. הרעיון: "${input.idea || "סיפור מפתיע לפי בחירתך"}". סוג: ${input.genre}. קהל: ${input.audience}. אורך: כ-${words} מילים בסך הכול. ${input.cast ? `מספר הדמויות מלבד המספר: ${input.cast}.` : "מספר הדמויות: כמה שהעלילה צריכה, עד חמש."}${keep.length ? ` השתמש בדמויות האלה: ${keep.map((c) => `${c.name} (${c.role || c.style})`).join(", ")}.` : ""} בנה פתיחה שמושכת, סיבוך, שיא וסיום מספק. ${RULES}\nהצלילים האפשריים: ${await soundNames()}.\n${SHAPE}`, opts);
  const base = input.base ?? emptyStory(narratorVoice);
  return fromDraft(draft, { ...base, idea: input.idea, genre: input.genre, audience: input.audience, title: "" + base.title }, voices, narratorVoice);
}
/** שינוי בעלילה, בדמויות או בסגנון, לפי בקשה חופשית. מה שלא השתנה נשמר, וגם ההקלטות שלו. */
export async function reviseStory(story: Story, request: string, voices: VoiceOption[], narratorVoice: string, opts: RequestOptions): Promise<Story> {
  await permit("story");
  const name = (id: string) => story.characters.find((c) => c.id === id)?.name ?? NARRATOR;
  const now: Draft = { title: story.title, characters: story.characters.map(({ name: n, role, gender, style }) => ({ name: n, role, gender, style })), lines: story.lines.map((l) => (l.kind === "speech" ? { who: name(l.who), text: l.text, ...(l.style ? { style: l.style } : {}) } : l.kind === "sound" ? { sound: l.name, under: l.under } : { pause: l.seconds })) };
  const draft = await geminiJsonCall<Draft>(`זהו סיפור שמע קיים:\n${JSON.stringify(now)}\n\nבצע בו את השינוי הזה: "${request}". החזר את הסיפור המלא. שורות שאינן קשורות לשינוי העתק בדיוק, תו בתו. ${RULES}\nהצלילים האפשריים: ${await soundNames()}.\n${SHAPE}`, opts);
  return fromDraft(draft, story, voices, narratorVoice);
}

// ───────────── תסריט והפקה ─────────────
export const lineStyle = (story: Story, line: Extract<StoryLine, { kind: "speech" }>) => { const c = story.characters.find((x) => x.id === line.who); return [c?.style, line.style].map((s) => s?.trim()).filter(Boolean).join(". "); };
export const speechLines = (story: Story) => story.lines.filter((l): l is Extract<StoryLine, { kind: "speech" }> => l.kind === "speech" && /\p{L}|\p{N}/u.test(l.text));
/** הסיפור כתסריט קריא. משמש גם לכתוביות. */
export const storyScript = (story: Story) => story.lines.flatMap((l) => (l.kind === "speech" ? /\p{L}|\p{N}/u.test(l.text) ? [`${(story.characters.find((c) => c.id === l.who)?.name ?? NARRATOR).replace(/:/g, "")}: ${l.text.trim().replace(/\n+/g, " ")}`] : [] : l.kind === "sound" ? [`[צליל, ${l.name.replace(/[[\]]/g, "").slice(0, 45)}]`] : [])).join("\n");
export function planStory(story: Story): Plan {
  return speechLines(story).reduce<Plan>((sum, l) => { const voice = story.characters.find((c) => c.id === l.who)?.voice ?? "", p = planSpeech(providerOf(voice), l.text); return { letters: sum.letters + p.letters, seconds: sum.seconds + p.seconds + story.gap, ms: sum.ms + p.ms / 2, requests: sum.requests + p.requests, cost: sum.cost === undefined && p.cost === undefined ? undefined : (sum.cost ?? 0) + (p.cost ?? 0) }; }, { letters: 0, seconds: 0, ms: 0, requests: 0 });
}
export const narrateLine = (story: Story, line: Extract<StoryLine, { kind: "speech" }>, opts: SpeechOptions): Promise<SpeechResult> => {
  const c = story.characters.find((x) => x.id === line.who);
  if (!c?.voice) throw new Error(`בחרו קול לדמות "${c?.name ?? "ללא שם"}".`);
  return narrate(line.text.trim().replace(/\n+/g, " "), lineStyle(story, line), c.voice, opts, "story");
};
export function checkStory(story: Story, opts: ApiCallOptions): string | null {
  const lines = speechLines(story); if (!lines.length) return "הסיפור עדיין ריק. כתבו שורות או השתמשו בכתיבה בעזרת AI.";
  for (const id of new Set(lines.map((l) => l.who))) { const c = story.characters.find((x) => x.id === id); if (!c?.voice) return `בחרו קול לדמות "${c?.name ?? ""}".`; if (providerOf(c.voice) === "elevenlabs" ? !opts.elevenKey : !opts.currentApiKey) return `חסר מפתח ${providerOf(c.voice) === "elevenlabs" ? "ElevenLabs" : "Gemini"} לקול של "${c.name}".`; }
  return null;
}
/** מפיק את כל השורות, שתיים במקביל. שורה שכבר הופקה באותו קול וסגנון אינה נשלחת שוב. */
async function produceLines(story: Story, opts: SpeechOptions): Promise<Map<string, SpeechResult>> {
  const lines = speechLines(story), results = new Map<string, SpeechResult>(), total = lines.reduce((n, l) => n + l.text.length, 0), startedAt = Date.now(), expectedMs = planStory(story).ms; let next = 0, done = 0, failed = false;
  const report = (message?: string) => opts.onProgress?.({ done: results.size, total: lines.length, fraction: done / total, startedAt, expectedMs, message: message ?? `הוקלטו ${results.size} מתוך ${lines.length} שורות` } as SpeechProgress);
  report();
  await Promise.all([0, 1].map(async () => {
    while (next < lines.length && !failed) {
      const line = lines[next++];
      try { results.set(line.id, await narrateLine(story, line, { ...opts, onProgress: (p) => { if (p.message.startsWith("ממתין")) report(p.message); } })); done += line.text.length; report(); }
      catch (error) { failed = true; throw error; }
    }
  }));
  return results;
}

export async function buildStory(story: Story, opts: SpeechOptions) {
  await permit("story");
  const problem = checkStory(story, opts); if (problem) throw new Error(problem);
  const audio = await produceLines(story, opts);
  opts.onProgress?.({ done: 1, total: 1, fraction: 0.97, message: "מחבר קולות, צלילים ומוזיקה" });
  const { decodeBlob, peaksOf, primeSource } = await import("./studio/engine"), { makeProject, makeTrack } = await import("./studio/edits");
  type Source = import("./studio/types").Source; type Clip = import("./studio/types").Clip;
  const project = makeProject(owner, story.title), sources = new Map<string, Source>(), timing: number[] = [];
  const speakers = story.characters.filter((c) => speechLines(story).some((l) => l.who === c.id)), tracks = new Map(speakers.map((c) => [c.id, makeTrack("voice", undefined, c.name)])), effects = makeTrack("effect", undefined, "צלילים"), music = { ...makeTrack("music", undefined, "מוזיקה"), volume: story.music?.volume ?? 0.4, duck: 12, duckAttack: 0.4, duckRelease: 1.2 };
  const source = async (blob: Blob, name: string, kind: Source["kind"], origin?: string) => {
    const known = origin && [...sources.values()].find((s) => s.origin === origin); if (known) return known;
    const buffer = await decodeBlob(blob), made: Source = { id: newId(), name, kind, blob, duration: buffer.duration, peaks: peaksOf(buffer), createdAt: Date.now(), ...(origin ? { origin } : {}) };
    primeSource(made.id, buffer); sources.set(made.id, made); return made;
  };
  const clip = (s: Source, trackId: string, start: number, patch: Partial<Clip> = {}): Clip => ({ id: newId(), trackId, sourceId: s.id, name: s.name, kind: s.kind, start, offset: 0, length: s.duration, speed: 1, keepPitch: true, pitch: 0, gain: 1, fadeIn: 0, fadeOut: 0, muted: false, effects: [], ...patch });
  const clips: Clip[] = []; let at = story.music ? 1.6 : 0.2;
  for (const line of story.lines) {
    if (line.kind === "pause") { at += line.seconds; continue; }
    if (line.kind === "sound") {
      const s = await source(await soundBlob(line.sound), line.name, "effect", `sound:${line.sound}`), length = Math.min(s.duration, line.under ? 25 : 8);
      clips.push(clip(s, effects.id, at, { length, gain: line.volume, fadeOut: Math.min(line.under ? 2.5 : 0.4, length / 3), fadeIn: line.under ? Math.min(0.6, length / 4) : 0 }));
      at += line.under ? Math.min(0.6, length) : length + 0.15; continue;
    }
    const result = audio.get(line.id); if (!result) continue;
    const s = await source(result.blob, line.text.replace(/\[[^\]]*\]/g, "").trim().slice(0, 40), "story"), track = tracks.get(line.who)!;
    clips.push(clip(s, track.id, at)); timing.push(...(result.timing ?? []).map((t) => Math.round((t + at) * 100) / 100));
    at += s.duration + story.gap;
  }
  if (story.music) {
    const s = await source(await soundBlob(story.music.sound), story.music.name, "music", `sound:${story.music.sound}`), end = at + 2.5;
    for (let from = 0, n = 0; from < end && n < 200; n++) { const length = Math.min(s.duration, end - from), more = from + length < end - 0.01, blend = Math.min(1.5, length / 4); clips.push(clip(s, music.id, from, { length, fadeIn: n ? blend : 0.5, fadeOut: more ? blend : Math.min(2.5, length / 2) })); from += more ? length - blend : length; }
  }
  return { project: { ...project, tracks: [...tracks.values(), ...(clips.some((c) => c.trackId === effects.id) ? [effects] : []), ...(story.music ? [music] : [])], clips }, sources, timing };
}
/** מפיק את הסיפור לקובץ MP3 אחד. */
export async function produceStory(story: Story, opts: SpeechOptions) {
  const { project, sources, timing } = await buildStory(story, opts), { renderFile } = await import("./studio/render");
  const { blob, duration } = await renderFile(project, sources, { format: "mp3", signal: opts.signal, onProgress: (message, f) => opts.onProgress?.({ done: 1, total: 1, fraction: 0.97 + f * 0.02, message }) });
  const voices = [...new Set(speechLines(story).map((l) => story.characters.find((c) => c.id === l.who)!.voice))];
  return { blob, duration, title: story.title, voice: voices.slice(0, 4).join(" / "), style: "", kind: "story" as const, sourceText: storyScript(story), timing };
}
/** פותח את הסיפור כפרויקט חדש באולפן: ערוץ לכל דמות, לצלילים ולמוזיקה. */
export async function storyToStudio(story: Story, opts: SpeechOptions) {
  const { project, sources } = await buildStory(story, opts), { importProject, flushSave } = await import("./studio/store");
  await flushSave(); await importProject(project, [...sources.values()]);
}
