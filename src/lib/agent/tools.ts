import { maleVoice } from "../voiceMemory";
import type { SpeechProgress } from "../speechPipeline";
import type { AgentHost, AgentTool, Schema, ToolContext } from "./types";
import * as studio from "../studio/store";
import * as edits from "../studio/edits";
import * as player from "../studio/player";
import { clipDuration, clipEnd, MAX_PROJECT_SECONDS, projectEnd, type Clip, type StudioTrack, type TrackRole } from "../studio/types";
import { allEffects, effectDef, effectLabel, PRIMITIVE_TYPES, sanitizeNodes, saveCustomEffect } from "../studio/effects";
import { downloadBlob, EXPORT_FORMATS, type ExportFormat } from "../studio/exporter";
import { decodeBlob, renderProject } from "../studio/engine";
import { createMusic, MOODS, type MusicEngine } from "../music";
import { createSoundEffect, SOUND_EFFECTS } from "../sfx";
import { findSound, loadSounds, searchSounds, SOUND_CATEGORIES, type SoundCategory } from "../soundLibrary";
import { placeSound } from "../studio/browser";
import { geminiTextCall, getSelectedTtsModel, transcribeAudio } from "../gemini";
import { getVoicesForTtsModel, localizeVoiceOptions, styleInstruction } from "../catalogs";
import { elevenSound, listElevenVoices } from "../elevenlabs";
import { hasSpeechKey, narrate, narrateDialogue, planSpeech, PROVIDERS, providerOf, quotaNotice, speechModel, type SpeechProvider } from "../speech";
import { DIRECTIONS } from "../audio/directions";
import { podcastLength, prompts } from "../prompts";
import { notify } from "../notify";
import { quotaDay } from "../usage";
import { findRecording } from "./recordings";
import { moreTools } from "./moreTools";
import { creativeTools } from "./creativeTools";
import { encodeWavChannels } from "../audio/wav";
import { resample } from "../studio/dsp";

import { siteTools } from "./siteTools";
import { patternSummary, studioTools } from "./studioTools";

const str = (description: string, options?: string[]): Schema => ({ type: "string", description, ...(options ? { enum: options } : {}) });
const num = (description: string): Schema => ({ type: "number", description });
const bool = (description: string): Schema => ({ type: "boolean", description });
const list = (items: Schema, description: string): Schema => ({ type: "array", items, description });
const obj = (properties: Record<string, Schema>, required: string[] = []): Schema => ({ type: "object", properties, required });
const clipsArg = list({ type: "string" }, 'מזהי קליפים, או ["selected"], ["all"], ["last"], ["narration"], ["music"], ["effect"]');
const trackArg = str("מזהה ערוץ או שמו");

const round = (value: number) => Math.round(value * 100) / 100;
const short = (id: string) => id.slice(0, 8);
const clampTo = (value: unknown, min: number, max: number): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`הערך ${String(value)} אינו מספר.`);
  return Math.min(max, Math.max(min, n));
};

function resolveClips(refs: unknown): Clip[] {
  const { project, selection } = studio.getStudio();
  const wanted = (Array.isArray(refs) ? refs : refs ? [refs] : ["selected"]).map(String);
  const found = new Map<string, Clip>();
  for (const ref of wanted) {
    const matches = ref === "all" ? project.clips : ref === "selected" ? project.clips.filter((c) => selection.includes(c.id)) : ref === "last" ? project.clips.slice(-1)
      : ref === "narration" ? project.clips.filter((c) => ["narration", "podcast", "recording"].includes(c.kind)) : ref === "music" || ref === "effect" ? project.clips.filter((c) => c.kind === ref)
      : ref.length >= 4 && project.clips.some((c) => c.id.startsWith(ref)) ? project.clips.filter((c) => c.id.startsWith(ref)) : project.clips.filter((c) => c.name === ref);
    matches.forEach((c) => found.set(c.id, c));
  }
  if (!found.size) throw new Error(`לא נמצאו קליפים עבור ${JSON.stringify(wanted)}. קרא ל-get_state כדי לראות את המזהים.`);
  return [...found.values()];
}
const clipIds = (refs: unknown) => resolveClips(refs).map((c) => c.id);
function resolveTrack(ref: unknown): StudioTrack {
  const { tracks } = studio.getStudio().project, value = String(ref ?? "");
  const track = tracks.find((t) => t.id.startsWith(value) && value.length >= 4) ?? tracks.find((t) => t.name === value) ?? tracks.find((t) => t.role === value);
  if (!track) throw new Error(`הערוץ "${value}" לא נמצא. הערוצים: ${tracks.map((t) => t.name).join(", ")}`);
  return track;
}
const describeClip = (c: Clip) => ({
  id: short(c.id), name: c.name, kind: c.kind, track: short(c.trackId), start: round(c.start), end: round(clipEnd(c)), duration: round(clipDuration(c)),
  ...(c.gain !== 1 ? { gain_percent: Math.round(c.gain * 100) } : {}), ...(c.speed !== 1 ? { speed: c.speed } : {}), ...(c.pitch ? { pitch: c.pitch } : {}),
  ...(c.fadeIn ? { fade_in: round(c.fadeIn) } : {}), ...(c.fadeOut ? { fade_out: round(c.fadeOut) } : {}), ...(c.muted ? { muted: true } : {}),
  ...(c.effects.length ? { effects: c.effects.map((e) => effectLabel(e.type)) } : {}),
});
const summary = () => { const { project } = studio.getStudio(); return { project_duration: round(projectEnd(project)), clips: project.clips.length }; };

/** קולות לשני דוברים. מה שלא צוין מושלם בקול גברי אחר של אותו ספק. */
async function resolvePair(host: AgentHost, refs: [unknown, unknown]): Promise<[string, string]> {
  let [a, b] = await Promise.all(refs.map((r) => (r ? resolveVoice(host, r) : "")));
  if (a && b) return [a, b];
  const provider = providerOf(a || b || host.voice), voices = await voicesOf(host, provider);
  a ||= providerOf(host.voice) === provider && host.voice !== b ? host.voice : maleVoice(voices, b)?.id ?? "";
  b ||= maleVoice(voices, a)?.id ?? "";
  if (!a || !b) throw new Error("לא נמצאו קולות לדוברים. קרא ל-list_options עם category=voices.");
  return [a, b];
}
async function voicesOf(host: AgentHost, provider: SpeechProvider) {
  if (host.provider === provider && host.voices.length) return host.voices;
  return provider === "elevenlabs" ? listElevenVoices(host.apiOpts) : localizeVoiceOptions(getVoicesForTtsModel(getSelectedTtsModel()));
}
async function resolveVoice(host: AgentHost, ref: unknown): Promise<string> {
  if (!ref) return host.voice;
  const value = String(ref).trim().toLowerCase(), find = (list: AgentHost["voices"]) => list.find((v) => v.id.toLowerCase() === value || v.name.toLowerCase() === value), other: SpeechProvider = host.provider === "gemini" ? "elevenlabs" : "gemini";
  const voice = find(host.voices) ?? (hasSpeechKey(other, host.apiOpts) ? find(await voicesOf(host, other).catch(() => [])) : undefined);
  if (!voice) throw new Error(`הקול "${ref}" לא נמצא. קרא ל-list_options עם category=voices.`);
  return voice.id;
}
function resolveStyle(host: AgentHost, ref: unknown): string {
  if (!ref) return host.style;
  const value = String(ref).trim();
  return host.allStyles.find((s) => s.value === value || s.label === value)?.value ?? value;
}
function requireAccount(host: AgentHost) {
  if (!host.canCreate) throw new Error("המשתמש אינו מחובר. הפקת קריינות דורשת התחברות: הצע לו להתחבר דרך כפתור ההתחברות.");
}
/** בודק מפתח ומכסה לפני הפקה, כדי לא להתחיל משהו שלא יוכל להסתיים. */
async function beforeSpeech(text: string, voice: string, ctx: ToolContext) {
  const h = ctx.host(), provider = providerOf(voice), label = PROVIDERS.find((p) => p.value === provider)!.label;
  if (!hasSpeechKey(provider, h.apiOpts)) throw new Error(`אין מפתח ${label}. המשתמש יכול להוסיף אותו בהגדרות, בעמוד המפתחות.`);
  const plan = planSpeech(provider, text), notice = await quotaNotice(provider, { ...plan, chars: text.length }, h.apiOpts).catch(() => null);
  if (!notice) return;
  notify({ type: "quota", title: notice.level === "low" ? "המכסה עומדת להסתיים" : "אין מספיק מכסה להפקה", body: notice.text, href: "/settings/usage", key: `quota:${provider}:${notice.level}:${quotaDay()}` });
  if (notice.level === "blocked" && !await ctx.confirm(`${notice.text}\n\nלנסות להפיק בכל זאת?`)) throw new Error("ההפקה לא התחילה, כי המכסה אינה מספיקה והמשתמש בחר לא לנסות.");
}
const speechProgress = (ctx: ToolContext) => (p: SpeechProgress) => ctx.progress(p.message, p.fraction ?? (p.startedAt && p.expectedMs ? Math.min(0.95, (Date.now() - p.startedAt) / p.expectedMs) : undefined));
const placement = { add_to_studio: bool("להוסיף לציר הזמן באולפן. ברירת מחדל true"), start: num("זמן התחלה בציר בשניות. ברירת מחדל: אחרי הקליפ האחרון בערוץ") };

async function placeTrack(host: AgentHost, item: { blob: Blob; title: string; voice: string; style: string; kind: "narration" | "podcast" | "music" | "story"; duration?: number; sourceText?: string; timing?: number[]; model?: string }, args: any) {
  const saved = await host.addTrack(item);
  if (args.add_to_studio === false) return { library_id: short(saved.id), title: saved.title, duration: item.duration && round(item.duration) };
  const clip = await studio.addAudio({ blob: item.blob, name: item.title, kind: item.kind, origin: `track:${saved.id}` }, { start: args.start === undefined ? undefined : clampTo(args.start, 0, MAX_PROJECT_SECONDS) });
  return { library_id: short(saved.id), clip_id: short(clip.id), clip: describeClip(clip) };
}

export const builtInTools: AgentTool[] = [
  {
    name: "get_state", label: "בודק את מצב הפרויקט",
    description: "מחזיר את מצב הפרויקט באולפן (ערוצים, קליפים, זמנים), ההקלטות בספרייה, הטיוטה, הקול והסגנון. קרא לזה לפני עריכה של משהו קיים.",
    run: (_args, { host }) => {
      const { project, selection, range, canUndo } = studio.getStudio(), h = host();
      return {
        page: h.page, project: { name: project.name, duration: round(projectEnd(project)), master_percent: Math.round(project.master.volume * 100) },
        tracks: project.tracks.map((t) => ({ id: short(t.id), name: t.name, role: t.role, volume_percent: Math.round(t.volume * 100), pan: t.pan, mute: t.mute, solo: t.solo, duck_db: t.duck, compress: t.compress, reverb: t.reverb, eq: [t.low, t.mid, t.high], ...(t.effects.length ? { effects: t.effects.map((e) => effectLabel(e.type)) } : {}), ...(t.automation.length ? { automation_points: t.automation.length } : {}) })), bpm: project.bpm, beats: project.beats, loop: project.loop, markers: project.markers.map((m) => ({ name: m.name, time: round(m.time) })), patterns: patternSummary(),
        clips: project.clips.slice(0, 150).map(describeClip), selected: selection.map(short), range, can_undo: canUndo, playback: player.playbackStatus(), playhead: round(player.playhead()),
        library: h.tracks.slice(0, 30).map((t) => ({ id: short(t.id), title: t.title, kind: t.kind, duration: t.duration && round(t.duration) })),
        draft_text: h.draftText.slice(0, 1500), voice: h.voice, provider: h.provider, style: h.style, logged_in: h.canCreate,
      };
    },
  },
  {
    name: "list_options", label: "בודק אפשרויות זמינות", description: "רשימת הקולות של ספק, הסגנונות, ההנחיות הקוליות, האפקטים לקליפ, מצבי הרוח למוזיקה או אפקטי הקול הזמינים.",
    parameters: obj({ category: str("הקטגוריה", ["voices", "styles", "directions", "effects", "moods", "sound_effects"]), provider: str("ספק הקולות. ברירת מחדל: הנוכחי", ["gemini", "elevenlabs"]), search: str("סינון חופשי, למשל נשי, גברי או רגוע") }, ["category"]),
    run: async ({ category, search, provider }, { host }) => {
      const h = host(), q = String(search || "").trim().toLowerCase(), pick = (text: string) => !q || text.toLowerCase().includes(q);
      const gender = { male: "גברי", female: "נשי", neutral: "ניטרלי" };
      if (category === "directions") return DIRECTIONS.map((d) => d.names[0]);
      if (category === "voices") return (await voicesOf(h, provider === "gemini" || provider === "elevenlabs" ? provider : h.provider)).map((v) => ({ id: v.id, name: v.name, gender: gender[v.gender ?? "neutral"], character: v.description })).filter((v) => pick(Object.values(v).join(" "))).slice(0, 60);
      if (category === "styles") return h.allStyles.filter((s) => pick(`${s.value} ${s.label}`)).map((s) => ({ value: s.value, label: s.label }));
      if (category === "effects") return allEffects().filter((e) => pick(`${e.value} ${e.label}`)).map((e) => ({ value: e.value, label: e.label }));
      if (category === "moods") return MOODS.map((m) => ({ value: m.id, label: m.label, tempo: m.tempo }));
      return Promise.all([loadSounds()]).then(([all]) => searchSounds(all, q).slice(0, 80).map((s) => ({ id: s.id, name: s.name, seconds: s.seconds })));
    },
  },
  {
    name: "write_text", label: "כותב טקסט לקריינות", description: "מציב טקסט בתיבת הטקסט של עמוד הקריינות, בלי להפיק אודיו.",
    parameters: obj({ text: str("הטקסט המלא") }, ["text"]),
    run: ({ text }, { host }) => { host().setDraftText(String(text)); return { ok: true, characters: String(text).length }; },
  },
  {
    name: "set_voice_and_style", label: "בוחר קול וסגנון", description: "קובע את הקול והסגנון לקריינות. קול של ספק אחר מחליף גם את הספק.",
    parameters: obj({ voice: str("מזהה או שם הקול"), style: str("ערך הסגנון") }),
    run: async ({ voice, style }, { host }) => {
      const h = host(), v = await resolveVoice(h, voice), s = resolveStyle(h, style);
      if (style && !h.allStyles.some((x) => x.value === s)) throw new Error("הסגנון לא נמצא. קרא ל-list_options עם category=styles.");
      if (voice) h.setVoice(v); if (style) h.setStyle(s);
      return { voice: v, style: s };
    },
  },
  {
    name: "create_narration", label: "מפיק קריינות", description: "מפיק קריינות מטקסט, שומר בספרייה ומוסיף לאולפן. הטקסט מוקרא מילה במילה. לשינוי הגשה באמצע הטקסט הוסף הנחיה בסוגריים מרובעים, למשל [דרמטי], [צוחק], [הפסקה] או [רגיל]: היא חלה על מה שאחריה ואינה מוקראת. לכמה קולות קרא לכלי כמה פעמים. בלי text מוקראת הטיוטה, וזה חוסך כתיבה חוזרת שלה.",
    parameters: obj({ text: str("הטקסט להקראה. אם חסר, תוקרא הטיוטה"), voice: str("מזהה או שם קול. רק אם המשתמש ביקש קול מסוים; אחרת הקול הנוכחי"), style: str("ערך סגנון מהרשימה, או תיאור חופשי באנגלית, למשל: slow, warm, reassuring"), title: str("שם קצר להקלטה"), ...placement }),
    run: async (args, ctx) => {
      const { host, signal } = ctx, h = host(); requireAccount(h);
      const text = String(args.text || h.draftText).trim();
      if (!text) throw new Error("אין טקסט להקראה.");
      const voice = await resolveVoice(h, args.voice), style = resolveStyle(h, args.style);
      await beforeSpeech(text, voice, ctx);
      const result = await narrate(text, styleInstruction(h.allStyles, style), voice, { ...h.apiOpts, signal, onProgress: speechProgress(ctx) });
      // קול שהמשתמש ביקש והצליח נשאר הקול הנוכחי גם להמשך.
      if (args.voice) host().setVoice(voice);
      return { ...(await placeTrack(host(), { blob: result.blob, duration: result.duration, timing: result.timing, title: String(args.title || text.slice(0, 40)), voice, style, kind: "narration", sourceText: text, model: speechModel(providerOf(voice)) }, args)), ...(result.notice ? { notice: result.notice } : {}) };
    },
  },
  {
    name: "create_podcast", label: "מפיק דו-שיח", description: "מפיק דו-שיח בשני קולות של אותו ספק. תן script מוכן שבו כל שורה מתחילה בשם הדובר ונקודתיים, או topic (ואם המשתמש ציין אורך, גם minutes) והתסריט ייכתב לבד. העדף topic כשאין תסריט. אפשר לשלב הנחיות קוליות בסוגריים מרובעים.",
    parameters: obj({ topic: str("נושא ודגשים, במקום תסריט"), minutes: num("אורך בדקות, 1 עד 20. רק אם המשתמש ביקש"), script: str("תסריט מלא"), speaker_a: str("שם דובר ראשון, כפי שמופיע בתסריט"), voice_a: str("קול דובר ראשון. חסר: קול גברי"), speaker_b: str("שם דובר שני"), voice_b: str("קול דובר שני. חסר: קול גברי אחר"), style: str("סגנון"), title: str("שם"), ...placement }, ["speaker_a", "speaker_b"]),
    run: async (args, ctx) => {
      const { host, signal, progress } = ctx, h = host(); requireAccount(h);
      const voices = await resolvePair(h, [args.voice_a, args.voice_b]), style = resolveStyle(h, args.style || "podcast");
      const a = String(args.speaker_a).trim(), b = String(args.speaker_b).trim();
      if (!args.script && !args.topic) throw new Error("חסר נושא או תסריט.");
      if (!args.script) progress("כותב תסריט");
      const script = String(args.script || await geminiTextCall(prompts.podcastScript(String(args.topic), a, b, podcastLength(args.minutes ? clampTo(args.minutes, 1, 20) : undefined)), { ...h.apiOpts, signal }));
      await beforeSpeech(script, voices[0], ctx);
      const result = await narrateDialogue(script, styleInstruction(h.allStyles, style), [{ name: a, voice: voices[0] }, { name: b, voice: voices[1] }], { ...h.apiOpts, signal, onProgress: speechProgress(ctx) });
      return { ...(await placeTrack(host(), { blob: result.blob, duration: result.duration, timing: result.timing, title: String(args.title || (args.topic ? `פודקאסט: ${String(args.topic).slice(0, 40)}` : "פודקאסט")), voice: voices.join(" / "), style, kind: "podcast", sourceText: script, model: speechModel(providerOf(voices[0])) }, args)), ...(args.script ? {} : { script_opening: script.slice(0, 400) }), ...(result.notice ? { notice: result.notice } : {}) };
    },
  },
  {
    name: "create_music", label: "יוצר מוזיקת רקע", description: "יוצר מוזיקת רקע אינסטרומנטלית. engine=mood מהיר, חינמי ולא תלוי במכסה. engine=gemini מלחין לפי brief. engine=lyria (Google) ו-engine=eleven (ElevenLabs) איכותיים יותר ועולים כסף, השתמש בהם רק אם המשתמש ביקש. בערוץ מוזיקה פעילה הנמכה אוטומטית בזמן דיבור.",
    parameters: obj({ engine: str("מנוע", ["mood", "gemini", "lyria", "eleven"]), mood: str("מצב רוח", MOODS.map((m) => m.id)), brief: str("תיאור המוזיקה, לכל מנוע מלבד mood"), seconds: num("אורך בשניות. אם חסר: לאורך כל הפרויקט"), title: str("שם"), ...placement }),
    run: async (args, { host, signal, progress }) => {
      const h = host(), end = projectEnd(studio.getStudio().project), start = args.start === undefined ? 0 : clampTo(args.start, 0, MAX_PROJECT_SECONDS);
      const seconds = args.seconds ? clampTo(args.seconds, 8, 600) : end - start > 1 ? Math.min(600, Math.max(8, end - start + 1.5)) : 60;
      progress("מלחין ומעבד");
      const engine = (args.engine || (args.brief && !args.mood ? "gemini" : "mood")) as MusicEngine;
      const music = await createMusic({ engine, mood: String(args.mood || "calm"), brief: String(args.brief || ""), seconds }, { ...h.apiOpts, signal });
      const placed: any = await placeTrack(h, { blob: music.blob, duration: seconds, title: String(args.title || music.name), voice: "מוזיקה", style: String(args.mood || engine), kind: "music" }, { ...args, start });
      return placed;
    },
  },
  {
    name: "search_sounds", label: "מחפש במאגר הצלילים", description: "מחפש במאגר של מאות צלילים מוקלטים ומנגינות: טלפון, התראות, אווירות רקע, פתיחים, מעברים, דלתות, טבע ועוד. מחזיר מזהים ל-add_sound_effect.",
    parameters: obj({ query: str("מילה או שתיים בעברית, למשל גשם או צלצול טלפון"), category: str("קטגוריה", Object.keys(SOUND_CATEGORIES)) }),
    run: async ({ query, category }) => {
      const cat = category in SOUND_CATEGORIES ? (category as SoundCategory) : undefined, hits = searchSounds(await loadSounds(), String(query || ""), cat);
      return { total: hits.length, sounds: hits.slice(0, 40).map((s) => ({ id: s.id, name: s.name, category: SOUND_CATEGORIES[s.cat], seconds: s.seconds })) };
    },
  },
  {
    name: "add_sound_effect", label: "מוסיף צליל", description: "מוסיף לציר צליל מוקלט או מנגינה מהמאגר, לפי מזהה מ-search_sounds או לפי תיאור קצר בעברית.",
    parameters: obj({ name: str("מזהה, שם או תיאור קצר, למשל: פתיחת דלת"), start: num("זמן בשניות"), seconds: num("אורך מרבי. חסר: הצליל המלא"), volume_percent: num("עוצמה, 100 = מקור. לאווירת רקע מתאים 30 עד 50") }, ["name", "start"]),
    run: async ({ name, start, seconds, volume_percent }) => {
      const at = clampTo(start, 0, MAX_PROJECT_SECONDS), sound = await findSound(String(name));
      if (!sound && !SOUND_EFFECTS.includes(name)) throw new Error(`לא נמצא במאגר צליל שמתאים ל"${name}". נסה search_sounds עם מילה אחרת.`);
      const clip = sound ? await placeSound(sound.id, { start: at }) : await studio.addAudio({ blob: await createSoundEffect(name, seconds), name, kind: "effect" }, { start: at });
      if (seconds || volume_percent !== undefined) studio.updateClips([clip.id], (c) => ({ ...(seconds && sound ? { length: Math.min(c.length, clampTo(seconds, 0.05, 600)), fadeOut: Math.min(0.4, clampTo(seconds, 0.05, 600) / 4) } : {}), ...(volume_percent !== undefined ? { gain: clampTo(volume_percent, 0, 400) / 100 } : {}) }), "התאמת צליל");
      return { clip_id: short(clip.id), clip: describeClip(resolveClips([clip.id])[0]), ...(sound ? { source: `${sound.title}, ${sound.by} (CC0)` } : {}) };
    },
  },
  {
    name: "create_sound", label: "יוצר אפקט קולי", description: "יוצר אפקט קולי לפי תיאור חופשי דרך ElevenLabs, שומר בספרייה ומוסיף לציר. עולה קרדיטים: השתמש רק כשאין צליל מתאים ב-add_sound_effect.",
    parameters: obj({ description: str("תיאור הצליל, עדיף באנגלית"), seconds: num("אורך, 0.5 עד 30. בלי ערך האורך אוטומטי"), title: str("שם קצר בעברית"), start: num("זמן בציר") }, ["description", "title"]),
    run: async (a, { host, signal }) => {
      const h = host();
      if (!h.apiOpts.elevenKey) throw new Error("אין מפתח ElevenLabs. אפשר להשתמש ב-add_sound_effect בלי מפתח.");
      const blob = await elevenSound(String(a.description), a.seconds ? clampTo(a.seconds, 0.5, 30) : undefined, { ...h.apiOpts, signal }), { duration } = await decodeBlob(blob), saved = await h.addTrack({ blob, duration, title: String(a.title).slice(0, 60), voice: "אפקט קולי", style: "", kind: "audio" });
      const clip = await studio.addAudio({ blob, name: saved.title, kind: "effect", origin: `track:${saved.id}` }, { start: a.start === undefined ? undefined : clampTo(a.start, 0, MAX_PROJECT_SECONDS) });
      return { library_id: short(saved.id), clip_id: short(clip.id), clip: describeClip(clip) };
    },
  },
  {
    name: "add_from_library", label: "מוסיף הקלטה מהספרייה", description: "מוסיף לציר הזמן הקלטה קיימת מהספרייה.",
    parameters: obj({ recording: str("מזהה או שם ההקלטה"), start: num("זמן בשניות"), track: trackArg }, ["recording"]),
    run: async ({ recording, start, track }, { host }) => {
      const item = findRecording(host().tracks, recording);
      const clip = await studio.addAudio({ blob: item.blob, name: item.title, kind: item.kind, origin: `track:${item.id}` }, { start: start === undefined ? undefined : clampTo(start, 0, MAX_PROJECT_SECONDS), trackId: track ? resolveTrack(track).id : undefined });
      return { clip_id: short(clip.id), clip: describeClip(clip) };
    },
  },
  {
    name: "edit_clips", label: "עורך קליפים", description: "משנה מאפיינים של קליפים: מיקום, עוצמה, מהירות, גובה, דעיכות, השתקה, שם או ערוץ. שלח רק את מה שיש לשנות.",
    parameters: obj({ clips: clipsArg, start: num("מיקום חדש בשניות (לקליפ הראשון. השאר זזים איתו)"), move_by: num("הזזה יחסית בשניות"), track: trackArg, volume_percent: num("0 עד 400, 100 = מקור"), speed: num("0.5 עד 2"), keep_pitch: bool("לשמור על גובה הקול בשינוי מהירות"), pitch: num("חצאי טונים, ‎-12 עד 12"), fade_in: num("שניות"), fade_out: num("שניות"), muted: bool("השתקה"), name: str("שם חדש") }, ["clips"]),
    run: (args) => {
      const chosen = resolveClips(args.clips), base = Math.min(...chosen.map((c) => c.start));
      const shift = args.start !== undefined ? clampTo(args.start, 0, MAX_PROJECT_SECONDS) - base : args.move_by !== undefined ? Math.max(-base, clampTo(args.move_by, -MAX_PROJECT_SECONDS, MAX_PROJECT_SECONDS)) : 0;
      const trackId = args.track ? resolveTrack(args.track).id : undefined;
      studio.updateClips(chosen.map((c) => c.id), (c) => ({
        start: c.start + shift, ...(trackId ? { trackId } : {}),
        ...(args.volume_percent !== undefined ? { gain: clampTo(args.volume_percent, 0, 400) / 100 } : {}), ...(args.speed !== undefined ? { speed: clampTo(args.speed, 0.5, 2) } : {}),
        ...(args.keep_pitch !== undefined ? { keepPitch: !!args.keep_pitch } : {}), ...(args.pitch !== undefined ? { pitch: clampTo(args.pitch, -12, 12) } : {}),
        ...(args.fade_in !== undefined ? { fadeIn: clampTo(args.fade_in, 0, 30) } : {}), ...(args.fade_out !== undefined ? { fadeOut: clampTo(args.fade_out, 0, 30) } : {}),
        ...(args.muted !== undefined ? { muted: !!args.muted } : {}), ...(args.name ? { name: String(args.name) } : {}),
      }), "עריכת קליפים");
      return resolveClips(chosen.map((c) => c.id)).map(describeClip);
    },
  },
  {
    name: "set_effects", label: "מחיל אפקטים", description: "מוסיף, מחליף או מנקה אפקטים על קליפים.",
    parameters: obj({ clips: clipsArg, mode: str("אופן", ["add", "replace", "clear"]), effects: list(obj({ name: str("ערך או שם האפקט"), amount: num("עוצמה 0 עד 1") }, ["name"]), "האפקטים") }, ["clips", "mode"]),
    run: ({ clips, mode, effects }) => {
      const refs = (mode === "clear" ? [] : effects ?? []).map((e: any) => {
        const def = effectDef(String(e.name)) ?? allEffects().find((d) => d.label === e.name);
        if (!def) throw new Error(`האפקט "${e.name}" לא נמצא. קרא ל-list_options עם category=effects, או צור אותו ב-create_effect.`);
        return { type: def.value, amount: e.amount === undefined ? 1 : clampTo(e.amount, 0, 1) };
      });
      if (mode !== "clear" && !refs.length) throw new Error("לא צוינו אפקטים.");
      const ids = clipIds(clips);
      studio.updateClips(ids, (c) => ({ effects: mode === "add" ? [...c.effects.filter((e) => !refs.some((r: any) => r.type === e.type)), ...refs] : refs }), "אפקטים");
      return resolveClips(ids).map(describeClip);
    },
  },
  {
    name: "split_clips", label: "מפצל קליפים", description: "מפצל בנקודת זמן על הציר את הקליפים שצוינו, או את כל מה שנמצא שם.",
    parameters: obj({ time: num("זמן בשניות"), clips: clipsArg }, ["time"]),
    run: ({ time, clips }) => {
      const count = studio.split(clampTo(time, 0, MAX_PROJECT_SECONDS), clips ? clipIds(clips) : []);
      if (!count) throw new Error("אין קליפ בנקודה הזו.");
      return { split: count, right_parts: studio.getStudio().selection.map(short), clips: studio.getStudio().project.clips.map(describeClip) };
    },
  },
  {
    name: "delete_clips", label: "מוחק קליפים", description: "מוחק קליפים מהציר (ניתן לביטול). ripple מקרב את ההמשך באותו ערוץ.",
    parameters: obj({ clips: clipsArg, ripple: bool("לצמצם את הרווח") }, ["clips"]),
    run: ({ clips, ripple }) => { const ids = clipIds(clips); studio.commit("מחיקה", (p) => edits.removeClips(p, ids, !!ripple)); return { deleted: ids.length, ...summary() }; },
  },
  {
    name: "delete_range", label: "מוחק טווח זמן", description: "חותך ומוחק קטע זמן, למשל טעות או משפט מיותר.",
    parameters: obj({ start: num("שניות"), end: num("שניות"), track: trackArg, ripple: bool("לצמצם את הרווח. ברירת מחדל true") }, ["start", "end"]),
    run: ({ start, end, track, ripple }) => {
      const a = clampTo(start, 0, MAX_PROJECT_SECONDS), b = clampTo(end, 0, MAX_PROJECT_SECONDS);
      if (b <= a) throw new Error("סוף הטווח חייב להיות אחרי ההתחלה.");
      studio.commit("מחיקת טווח", (p) => edits.deleteRange(p, a, b, track ? resolveTrack(track).id : null, ripple !== false));
      return summary();
    },
  },
  {
    name: "keep_range", label: "חותך לטווח", description: "משאיר רק את הטווח שצוין ומוחק את כל השאר.", parameters: obj({ start: num("שניות"), end: num("שניות") }, ["start", "end"]),
    run: ({ start, end }) => { const a = clampTo(start, 0, MAX_PROJECT_SECONDS), b = clampTo(end, 0, MAX_PROJECT_SECONDS); if (b <= a) throw new Error("טווח לא תקין."); studio.commit("חיתוך לטווח", (p) => edits.keepRange(p, a, b)); return summary(); },
  },
  { name: "duplicate_clips", label: "משכפל קליפים", description: "משכפל קליפים ומציב את העותקים אחריהם.", parameters: obj({ clips: clipsArg }, ["clips"]), run: ({ clips }) => studio.duplicate(clipIds(clips)).map(describeClip) },
  { name: "merge_clips", label: "ממזג קליפים", description: "ממזג כמה קליפים לקליפ אחד, כולל האפקטים.", parameters: obj({ clips: clipsArg }, ["clips"]), run: async ({ clips }) => describeClip(await studio.merge(clipIds(clips))) },
  { name: "normalize_clips", label: "מאזן עוצמה", description: "מביא דיבור לעוצמה אחידה ומקצועית.", parameters: obj({ clips: clipsArg, target_db: num("יעד RMS, ברירת מחדל ‎-18") }, ["clips"]), run: async ({ clips, target_db }) => ({ normalized: await studio.normalize(clipIds(clips), target_db === undefined ? -18 : clampTo(target_db, -40, -8)) }) },
  {
    name: "remove_silence", label: "מסיר שקטים", description: "מקצר שקטים ארוכים בקריינות ומשאיר הפסקות טבעיות.", parameters: obj({ clips: clipsArg, min_gap: num("שקט ארוך מכך יקוצר, ברירת מחדל 0.6 שניות") }, ["clips"]),
    run: ({ clips, min_gap }) => ({ seconds_removed: round(studio.removeSilence(clipIds(clips), min_gap === undefined ? 0.6 : clampTo(min_gap, 0.2, 10))), ...summary() }),
  },
  { name: "crossfade_clips", label: "יוצר מעבר הדרגתי", description: "יוצר מעבר רך בין קליפים סמוכים באותו ערוץ.", parameters: obj({ clips: clipsArg, seconds: num("משך המעבר") }, ["clips"]), run: ({ clips, seconds }) => { studio.crossfadeClips(clipIds(clips), seconds === undefined ? 0.6 : clampTo(seconds, 0.05, 10)); return summary(); } },
  { name: "fit_music", label: "מתאים את אורך המוזיקה", description: "מאריך בלולאה או מקצר מוזיקה לאורך הקריינות, עם דעיכה בסוף.", parameters: obj({ clip: str('מזהה הקליפ, או "music"'), end: num("זמן סיום. אם חסר: סוף הקריינות") }), run: ({ clip, end }) => { studio.fitToProject(clipIds([clip || "music"])[0], end === undefined ? undefined : clampTo(end, 1, MAX_PROJECT_SECONDS)); return summary(); } },
  {
    name: "edit_track", label: "מכוון ערוץ", description: "משנה הגדרות ערוץ במיקסר. שלח רק את מה שיש לשנות.",
    parameters: obj({ track: trackArg, name: str("שם חדש"), volume_percent: num("0 עד 150"), pan: num("‎-1 שמאל עד 1 ימין"), mute: bool("השתקה"), solo: bool("סולו"), low: num("בס בדציבלים, ‎-15 עד 15"), mid: num("אמצע"), high: num("גבוהים"), compress: num("דחיסה 0 עד 1"), reverb: num("הדהוד 0 עד 1"), duck_db: num("הנמכה אוטומטית בזמן דיבור, 0 (כבוי) עד 30"), duck_attack: num("זמן הירידה של המוזיקה בשניות, 0.05 עד 2"), duck_release: num("זמן החזרה לעוצמה המלאה בשניות, 0.1 עד 5"), duck_sensitivity: num("רגישות לדיבור 0 עד 100. ברירת מחדל 50") }, ["track"]),
    run: (args) => {
      const track = resolveTrack(args.track), patch: Partial<StudioTrack> = {};
      if (args.name) patch.name = String(args.name);
      if (args.volume_percent !== undefined) patch.volume = clampTo(args.volume_percent, 0, 150) / 100;
      if (args.pan !== undefined) patch.pan = clampTo(args.pan, -1, 1);
      if (args.mute !== undefined) patch.mute = !!args.mute;
      if (args.solo !== undefined) patch.solo = !!args.solo;
      for (const band of ["low", "mid", "high"] as const) if (args[band] !== undefined) patch[band] = clampTo(args[band], -15, 15);
      for (const key of ["compress", "reverb"] as const) if (args[key] !== undefined) patch[key] = clampTo(args[key], 0, 1);
      if (args.duck_db !== undefined) patch.duck = Math.abs(clampTo(args.duck_db, -30, 30));
      if (args.duck_attack !== undefined) patch.duckAttack = clampTo(args.duck_attack, 0.05, 2);
      if (args.duck_release !== undefined) patch.duckRelease = clampTo(args.duck_release, 0.1, 5);
      if (args.duck_sensitivity !== undefined) patch.duckSensitivity = clampTo(args.duck_sensitivity, 0, 100) / 100;
      studio.updateTrack(track.id, patch);
      return { track: track.name, changed: patch };
    },
  },
  { name: "add_track", label: "מוסיף ערוץ", description: "מוסיף ערוץ ריק.", parameters: obj({ role: str("סוג", ["voice", "music", "effect", "audio"]), name: str("שם") }, ["role"]), run: ({ role, name }) => { const t = studio.addTrack(["voice", "music", "effect", "audio"].includes(role) ? role as TrackRole : "audio", name); return { track: short(t.id), name: t.name }; } },
  { name: "delete_track", label: "מוחק ערוץ", description: "מוחק ערוץ וכל הקליפים שבו (ניתן לביטול).", parameters: obj({ track: trackArg }, ["track"]), run: ({ track }) => { studio.removeTrack(resolveTrack(track).id); return summary(); } },
  { name: "set_master", label: "מכוון את המאסטר", description: "עוצמה כללית ומגביל שמונע צרימה.", parameters: obj({ volume_percent: num("0 עד 150"), limiter: bool("מגביל") }), run: ({ volume_percent, limiter }) => { studio.commit("מאסטר", (p) => ({ ...p, master: { ...p.master, volume: volume_percent === undefined ? p.master.volume : clampTo(volume_percent, 0, 150) / 100, limiter: limiter === undefined ? p.master.limiter : !!limiter } })); return studio.getStudio().project.master; } },
  {
    name: "playback", label: "שולט בהשמעה", description: "מנגן, עוצר או קופץ לזמן.", parameters: obj({ action: str("פעולה", ["play", "stop", "seek"]), time: num("זמן בשניות") }, ["action"]),
    run: async ({ action, time }) => {
      if (action === "stop") player.stop();
      else if (action === "seek") player.seek(clampTo(time, 0, MAX_PROJECT_SECONDS));
      else { if (!studio.getStudio().project.clips.length) throw new Error("אין מה לנגן: הפרויקט ריק."); await player.play(time === undefined ? undefined : clampTo(time, 0, MAX_PROJECT_SECONDS)); }
      return { status: player.playbackStatus() };
    },
  },
  {
    name: "export_mix", label: "מייצא קובץ", description: "מעבד את כל המיקס לקובץ. destination=download מוריד למחשב, library שומר בספרייה.",
    parameters: obj({ destination: str("יעד", ["download", "library"]), format: str("פורמט: phone הוא WAV מונו 8kHz למערכות טלפוניות", ["wav", "mp3", "phone"]), title: str("שם הקובץ"), start: num("תחילת טווח"), end: num("סוף טווח") }, ["destination"]),
    run: async ({ destination, format, title, start, end }, { host, progress }) => {
      const { project } = studio.getStudio(), range = start !== undefined || end !== undefined ? { start: clampTo(start ?? 0, 0, MAX_PROJECT_SECONDS), end: clampTo(end ?? projectEnd(project), 0, MAX_PROJECT_SECONDS) } : null;
      const kind = (EXPORT_FORMATS.find((f) => f.value === format) ?? EXPORT_FORMATS[0]), name = String(title || project.name);
      const { blob, duration } = await studio.renderMix(kind.value as ExportFormat, range, progress);
      if (destination === "library") { const t = await host().addTrack({ blob, title: name, voice: "מיקס", style: kind.label, kind: "mix", duration }); return { library_id: short(t.id), duration: round(duration) }; }
      downloadBlob(blob, `${name}.${kind.extension}`);
      return { file: `${name}.${kind.extension}`, duration: round(duration), size_kb: Math.round(blob.size / 1024) };
    },
  },
  { name: "split_by_silence", label: "מפצל לפי הפסקות", description: "מפצל קליפים באמצע כל הפסקה בדיבור, לעריכה משפט אחר משפט.", parameters: obj({ clips: clipsArg }), run: ({ clips }) => ({ cuts: studio.splitBySilence(clipIds(clips)), ...summary() }) },
  { name: "undo", label: "מבטל פעולה", description: "מבטל את פעולות העריכה האחרונות באולפן, או מחזיר אותן.", parameters: obj({ steps: num("כמה צעדים"), redo: bool("להחזיר במקום לבטל") }), run: ({ steps, redo }) => { let done = 0; for (let i = 0; i < clampTo(steps ?? 1, 1, 50); i++) { if (!(redo ? studio.redo() : studio.undo())) break; done++; } return { steps: done, ...summary() }; } },
  {
    name: "manage_project", label: "מנהל פרויקטים", description: "פרויקט חדש, פתיחה, שינוי שם, שכפול, רשימה או מחיקה (באישור המשתמש). הפרויקט הנוכחי נשמר תמיד.", parameters: obj({ action: str("פעולה", ["new", "open", "rename", "duplicate", "list", "delete"]), name: str("שם או מזהה") }, ["action"]),
    run: async ({ action, name }, ctx) => {
      if (action === "new") await studio.createProject(name);
      else if (action === "rename") studio.renameProject(String(name || ""));
      else if (action === "duplicate") await studio.duplicateProject();
      else {
        const projects = await studio.listProjects();
        if (action === "list") return projects.map((p) => ({ id: short(p.id), name: p.name, duration: round(projectEnd(p)), clips: p.clips.length }));
        const match = projects.find((p) => p.id.startsWith(String(name)) || p.name === name);
        if (!match) throw new Error("הפרויקט לא נמצא.");
        if (action === "delete") { if (!await ctx.confirm(`למחוק את הפרויקט "${match.name}"? אי אפשר לשחזר.`)) throw new Error("המשתמש לא אישר את המחיקה."); player.stop(); await studio.removeProject(match.id); return { deleted: match.name }; }
        await studio.openProject(match.id);
      }
      return { name: studio.getStudio().project.name, ...summary() };
    },
  },
  { name: "rename_recording", label: "משנה שם הקלטה", description: "משנה שם של הקלטה בספרייה.", parameters: obj({ recording: str("מזהה או שם"), title: str("השם החדש") }, ["recording", "title"]), run: async ({ recording, title }, { host }) => { const item = findRecording(host().tracks, recording); await host().renameTrack(item.id, String(title)); return { ok: true }; } },
  {
    name: "transcribe_clip", label: "מתמלל קליפ", description: "מתמלל דיבור מקליפ, למשל כדי להבין מה נאמר בהקלטה שהמשתמש העלה.", parameters: obj({ clip: str("מזהה הקליפ") }, ["clip"]),
    run: async ({ clip }, { host, signal }) => {
      const [target] = resolveClips([clip]);
      if (clipDuration(target) > 600) throw new Error("אפשר לתמלל עד 10 דקות בכל פעם. פצל את הקליפ.");
      await studio.patternsReady();
      const { project, sources } = studio.getStudio();
      const buffer = await renderProject({ ...project, clips: [{ ...target, start: 0, effects: [], muted: false }] }, sources, { dry: true });
      const [mono] = resample([buffer.getChannelData(0)], buffer.sampleRate / 16000);
      return { transcript: await transcribeAudio(encodeWavChannels([mono], 16000), { ...host().apiOpts, signal }) };
    },
  },
  {
    name: "create_effect", label: "בונה אפקט חדש", description: "בונה אפקט קול חדש מאבני בניין ושומר אותו לשימוש קבוע. אחר כך מחילים אותו ב-set_effects לפי שמו. דוגמה, קול מבונקר: highpass freq=300, lowpass freq=2500, reverb seconds=1.2 mix=0.35.",
    parameters: obj({
      name: str("שם האפקט בעברית"),
      nodes: list(obj({ type: str("אבן בניין", PRIMITIVE_TYPES), ...Object.fromEntries("freq gain q time feedback mix seconds amount threshold ratio depth rate value db semitones bits hold slice repeats density level".split(" ").map((f) => [f, { type: "number" } as Schema])) }, ["type"]), "השרשרת לפי הסדר"),
    }, ["name", "nodes"]),
    run: ({ name, nodes }) => {
      const clean = sanitizeNodes(nodes);
      if (!clean.length) throw new Error("לא התקבלו אבני בניין תקינות.");
      const effect = saveCustomEffect(String(name).trim().slice(0, 40), clean);
      return { effect: effect.id, name: effect.label, nodes: clean };
    },
  },
  ...studioTools,
  ...siteTools,
  ...moreTools,
  ...creativeTools,
];

export async function runTool(tools: AgentTool[], name: string, args: unknown, ctx: ToolContext): Promise<unknown> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error(`הכלי ${name} אינו קיים.`);
  return tool.run(args && typeof args === "object" ? args : {}, ctx);
}
