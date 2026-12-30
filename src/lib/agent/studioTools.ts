import type { AgentTool, Schema } from "./types";
import * as studio from "../studio/store";
import * as player from "../studio/player";
import { BEATS, beatPattern, cleanNotes, makeChannel, makePattern, mapPattern, MAX_BARS, setTempo } from "../studio/patterns";
import { DEFAULT_PARAMS, PRESETS, presetDef } from "../studio/instruments";
import { editableMood } from "../studio/browser";
import { allEffects, effectDef, effectLabel, isLiveEffect } from "../studio/effects";
import { createZip } from "../zip";
import { exportProjectFile } from "../studio/projectFile";
import { downloadBlob, EXPORT_FORMATS } from "../studio/exporter";
import { insertTime } from "../studio/edits";
import { MOODS } from "../music";
import { MAX_PROJECT_SECONDS, patternSteps, type Channel, type Pattern, type StudioTrack, type SynthParams } from "../studio/types";

const str = (description: string, options?: string[]): Schema => ({ type: "string", description, ...(options ? { enum: options } : {}) }), num = (description: string): Schema => ({ type: "number", description }), bool = (description: string): Schema => ({ type: "boolean", description });
const obj = (properties: Record<string, Schema>, required: string[] = []): Schema => ({ type: "object", properties, required }), list = (items: Schema, description: string): Schema => ({ type: "array", items, description });
const within = (value: unknown, min: number, max: number) => { const n = Number(value); if (!Number.isFinite(n)) throw new Error(`הערך ${String(value)} אינו מספר.`); return Math.min(max, Math.max(min, n)); };
const short = (id: string) => id.slice(0, 8);

function findPattern(ref: unknown): Pattern {
  const { patterns } = studio.getStudio().project, value = String(ref ?? ""), found = value ? patterns.find((p) => (value.length >= 4 && p.id.startsWith(value)) || p.name === value) : studio.activePattern();
  if (!found) throw new Error(`התבנית לא נמצאה. הקיימות: ${patterns.map((p) => `${p.name} (${short(p.id)})`).join(", ") || "אין"}`);
  return found;
}
function findTrack(ref: unknown): StudioTrack {
  const { tracks } = studio.getStudio().project, value = String(ref ?? ""), found = tracks.find((t) => (value.length >= 4 && t.id.startsWith(value)) || t.name === value || t.role === value);
  if (!found) throw new Error(`הערוץ לא נמצא. הקיימים: ${tracks.map((t) => t.name).join(", ")}`);
  return found;
}
const describe = (p: Pattern) => ({ id: short(p.id), name: p.name, bars: p.bars, steps: patternSteps(p, studio.getStudio().project.beats), instruments: p.channels.map((c) => ({ id: short(c.id), name: c.name, preset: c.preset, notes: c.notes.length, root: c.root })) });
const PARAMS = Object.keys(DEFAULT_PARAMS) as Array<keyof SynthParams>;
const LIMITS: Record<keyof SynthParams, [number, number]> = { cutoff: [80, 18000], resonance: [0.1, 15], attack: [0.001, 3], decay: [0.02, 4], sustain: [0, 1], release: [0.01, 4], tune: [-24, 24], vibrato: [0, 1], drive: [0, 1], reverb: [0, 1], delay: [0, 1] };
const instrumentSchema = obj({
  preset: str("הצליל", PRESETS.map((p) => p.id)), name: str("שם"), steps: list({ type: "number" }, "לתופים: מספרי הצעדים שמנגנים, מ-0. תיבה של 4/4 היא 16 צעדים, פעימה היא 4"),
  notes: list(obj({ step: num("צעד התחלה מ-0"), length: num("אורך בצעדים"), key: num("גובה MIDI, 60 הוא דו אמצעי"), velocity: num("עוצמה 0 עד 1") }, ["step", "key"]), "למנגינות ואקורדים"),
  velocity: num("עוצמת הצעדים 0 עד 1"), volume_percent: num("0 עד 150"), pan: num("-1 עד 1"), mute: bool("השתקה"), sound: obj(Object.fromEntries(PARAMS.map((k) => [k, num(`${LIMITS[k][0]} עד ${LIMITS[k][1]}`)]))),
}, ["preset"]);
function apply(channel: Channel, spec: any, steps: number): Channel {
  const params: Partial<SynthParams> = { ...channel.params };
  for (const key of PARAMS) if (spec.sound?.[key] !== undefined) params[key] = within(spec.sound[key], ...LIMITS[key]);
  const raw = Array.isArray(spec.notes) ? spec.notes : Array.isArray(spec.steps) ? spec.steps.map((step: number) => ({ step, key: channel.root, velocity: spec.velocity ?? 0.8 })) : null;
  return { ...channel, params, ...(spec.name ? { name: String(spec.name).slice(0, 40) } : {}), ...(raw ? { notes: cleanNotes(raw, steps, channel.root) } : {}), ...(spec.volume_percent !== undefined ? { volume: within(spec.volume_percent, 0, 150) / 100 } : {}), ...(spec.pan !== undefined ? { pan: within(spec.pan, -1, 1) } : {}), ...(spec.mute !== undefined ? { mute: !!spec.mute } : {}) };
}
const known = (preset: unknown) => { const id = String(preset ?? ""); if (!PRESETS.some((p) => p.id === id)) throw new Error(`הכלי "${id}" לא קיים. הזמינים: ${PRESETS.map((p) => `${p.id} (${p.label})`).join(", ")}`); return id; };

export const studioTools: AgentTool[] = [
  {
    name: "create_pattern", label: "מלחין תבנית", description: `יוצר תבנית נגינה (מקצב או מנגינה) ומציב אותה בציר. אפשר ready_beat מוכן, mood שהופך מוזיקת רקע לתווים לעריכה, או instruments משלך. התבנית משמשת כרקע לקריינות או כפתיח.`,
    parameters: obj({ name: str("שם"), ready_beat: str("מקצב מוכן", BEATS.map((b) => b.id)), mood: str("מוזיקה מוכנה כתווים", MOODS.map((m) => m.id)), bars: num(`תיבות, 1 עד ${MAX_BARS}`), swing: num("0 עד 1"), instruments: list(instrumentSchema, "הכלים והתווים"), place: bool("להציב בציר. ברירת מחדל true"), start: num("זמן התחלה בשניות"), repeat: num("כמה פעמים ברצף") }),
    run: (args) => {
      const { project } = studio.getStudio(), bars = args.bars === undefined ? undefined : Math.round(within(args.bars, 1, MAX_BARS));
      let pattern: Pattern;
      if (args.mood) { if (!MOODS.some((m) => m.id === args.mood)) throw new Error("מצב הרוח לא קיים."); pattern = editableMood(args.mood); }
      else {
        const base = args.ready_beat ? beatPattern(String(args.ready_beat)) : makePattern(String(args.name || "תבנית"), [], bars ?? 1), size = bars ?? base.bars, steps = size * project.beats * 4;
        const channels = base.channels.map((c) => ({ ...c, notes: Array.from({ length: Math.ceil(size / base.bars) }, (_, i) => c.notes.map((n) => ({ ...n, step: n.step + i * base.bars * project.beats * 4 }))).flat().filter((n) => n.step < steps) }));
        const mine = (args.instruments ?? []).slice(0, 24).map((spec: any) => apply(makeChannel(known(spec.preset)), spec, steps));
        if (!channels.length && !mine.length) throw new Error("ציין ready_beat, mood או instruments.");
        pattern = studio.addPattern({ ...base, name: String(args.name || base.name).slice(0, 60), bars: size, swing: args.swing === undefined ? 0 : within(args.swing, 0, 1), channels: [...channels, ...mine] });
      }
      studio.setView({ dock: "rack" });
      const clips = args.place === false ? [] : studio.placePattern(pattern.id, { start: args.start === undefined ? undefined : within(args.start, 0, MAX_PROJECT_SECONDS), repeat: args.repeat === undefined ? 1 : within(args.repeat, 1, 100) });
      return { pattern: describe(studio.patternById(pattern.id)!), clip_ids: clips.map((c) => short(c.id)) };
    },
  },
  {
    name: "edit_pattern", label: "עורך תבנית", description: "משנה תבנית קיימת: שם, אורך, נדנוד, הוספת כלי, עריכת כלי (תווים, צליל, עוצמה), מחיקת כלי, הצבה בציר או מחיקת התבנית. קריאה בלי שינוי מחזירה את התבנית עם כל התווים.",
    parameters: obj({ pattern: str("מזהה או שם. חסר = הפעילה"), name: str("שם חדש"), bars: num("תיבות"), swing: num("0 עד 1"), add: list(instrumentSchema, "כלים להוספה"), edit: list(obj({ instrument: str("מזהה או שם הכלי"), ...instrumentSchema.properties }, ["instrument"]), "כלים לעריכה"), remove: list({ type: "string" }, "כלים למחיקה"), place_at: num("הצבה בזמן הזה"), repeat: num("חזרות"), delete: bool("מחיקת התבנית והקליפים שלה (ניתן לביטול)") }),
    run: (args) => {
      const pattern = findPattern(args.pattern), { project } = studio.getStudio();
      if (args.delete) { studio.removePattern(pattern.id); return { deleted: pattern.name }; }
      const find = (ref: string) => { const c = pattern.channels.find((x) => (ref.length >= 4 && x.id.startsWith(ref)) || x.name === ref || x.preset === ref); if (!c) throw new Error(`הכלי "${ref}" לא נמצא בתבנית.`); return c.id; };
      const bars = args.bars === undefined ? pattern.bars : Math.round(within(args.bars, 1, MAX_BARS)), steps = bars * project.beats * 4, removed = new Set<string>((args.remove ?? []).map((r: unknown) => find(String(r)))), edits = new Map<string, any>((args.edit ?? []).map((e: any) => [find(String(e.instrument)), e])), added = (args.add ?? []).map((s: any) => apply(makeChannel(known(s.preset)), s, steps));
      if (args.name || args.bars !== undefined || args.swing !== undefined || removed.size || edits.size || added.length) studio.commit("עריכת תבנית", (p) => mapPattern(p, pattern.id, (x) => ({
        ...x, bars, name: args.name ? String(args.name).slice(0, 60) : x.name, swing: args.swing === undefined ? x.swing : within(args.swing, 0, 1),
        channels: [...x.channels.filter((c) => !removed.has(c.id)).map((c) => { const e = edits.get(c.id); return e ? apply(e.preset ? { ...c, preset: known(e.preset), root: presetDef(e.preset).root } : c, e, steps) : c; }), ...added],
      })));
      studio.setStudio({ activePattern: pattern.id });
      if (args.place_at !== undefined || args.repeat !== undefined) studio.placePattern(pattern.id, { start: args.place_at === undefined ? undefined : within(args.place_at, 0, MAX_PROJECT_SECONDS), repeat: args.repeat });
      const now = studio.patternById(pattern.id)!;
      return { ...describe(now), detail: now.channels.map((c) => ({ id: short(c.id), notes: c.notes.slice(0, 120), sound: c.params })) };
    },
  },
  { name: "set_tempo", label: "קובע קצב", description: "קובע BPM ומספר פעימות בתיבה. תבניות מתאימות את עצמן, הקלטות לא משתנות.", parameters: obj({ bpm: num("40 עד 220"), beats: num("פעימות בתיבה, 2 עד 7") }), run: ({ bpm, beats }) => { studio.commit("קצב", (p) => setTempo(p, bpm === undefined ? p.bpm : within(bpm, 40, 220), beats === undefined ? p.beats : within(beats, 2, 7))); const { project } = studio.getStudio(); return { bpm: project.bpm, beats: project.beats }; } },
  {
    name: "set_track_effects", label: "אפקטים על ערוץ", description: "קובע את שרשרת האפקטים, סינון הנמוכים או הצבע של ערוץ שלם, או את אפקטי המאסטר. חלק מהאפקטים פועלים רק על קליפ, ואז השתמש ב-set_effects.",
    parameters: obj({ track: str('מזהה או שם ערוץ, או "master"'), effects: list(obj({ name: str("ערך או שם"), amount: num("0 עד 1") }, ["name"]), "השרשרת המלאה. רשימה ריקה מנקה"), low_cut_hz: num("0 עד 400"), color_hue: num("0 עד 360") }, ["track"]),
    run: (args) => {
      const effects = args.effects?.map((e: any) => { const def = effectDef(String(e.name)) ?? allEffects().find((d) => d.label === e.name); if (!def) throw new Error(`האפקט "${e.name}" לא נמצא.`); if (!isLiveEffect(def.value)) throw new Error(`האפקט "${def.label}" פועל רק על קליפ. השתמש ב-set_effects.`); return { type: def.value, amount: e.amount === undefined ? 1 : within(e.amount, 0, 1) }; }).filter((e: any, i: number, all: any[]) => all.findIndex((x) => x.type === e.type) === i);
      if (args.track === "master") { if (effects) studio.commit("אפקטי מאסטר", (p) => ({ ...p, master: { ...p.master, effects } })); return { master: studio.getStudio().project.master }; }
      const track = findTrack(args.track);
      studio.updateTrack(track.id, { ...(effects ? { effects } : {}), ...(args.low_cut_hz !== undefined ? { lowCut: within(args.low_cut_hz, 0, 400) } : {}), ...(args.color_hue !== undefined ? { hue: within(args.color_hue, 0, 360) } : {}) }, "אפקטים על ערוץ");
      return { track: track.name, effects: findTrack(track.id).effects.map((e) => effectLabel(e.type)) };
    },
  },
  {
    name: "set_automation", label: "אוטומציית עוצמה", description: "קובע עקומת עוצמה לאורך הזמן לערוץ, למשל עלייה בפתיחה וירידה כשמתחיל הדיבור. רשימה ריקה מבטלת.", parameters: obj({ track: str("ערוץ"), points: list(obj({ time: num("שניות"), volume_percent: num("0 עד 150") }, ["time", "volume_percent"]), "הנקודות") }, ["track", "points"]),
    run: ({ track, points }) => { const t = findTrack(track), automation = (points ?? []).slice(0, 500).map((p: any) => ({ time: within(p.time, 0, MAX_PROJECT_SECONDS), value: within(p.volume_percent, 0, 150) / 100 })).sort((a: any, b: any) => a.time - b.time); studio.updateTrack(t.id, { automation }, "אוטומציית עוצמה"); studio.setView({ automation: automation.length > 0 }); return { track: t.name, points: automation.length }; },
  },
  {
    name: "studio_view", label: "מסדר את האולפן", description: "פותח וסוגר חלונות באולפן, קובע כלי, הצמדה, סרגל, זום, מטרונום, ספירה לפני הקלטה ולולאה.",
    parameters: obj({ dock: str("החלון התחתון", ["mixer", "rack", "piano", "sound", "none"]), browser: bool("דפדפן"), inspector: bool("פאנל עריכה"), automation: bool("אוטומציה"), ruler: str("סרגל", ["time", "bars"]), tool: str("כלי", ["select", "razor", "draw", "erase", "mute", "slip"]), snap: str("הצמדה", ["off", "auto", "bar", "beat", "step", "second"]), metronome: bool("מטרונום"), count_in: bool("ספירה לפני הקלטה"), track_height: num("56 עד 140"), zoom: num("פיקסלים לשנייה, 1 עד 600"), loop_start: num("תחילת לולאה"), loop_end: num("סוף לולאה. 0 מבטל") }),
    run: (a) => {
      const view: Partial<studio.StudioView> = {};
      if (["mixer", "rack", "piano", "sound", "none"].includes(a.dock)) view.dock = a.dock === "none" ? null : a.dock;
      for (const key of ["browser", "inspector", "automation", "metronome"] as const) if (a[key] !== undefined) view[key] = !!a[key];
      if (a.count_in !== undefined) view.countIn = !!a.count_in;
      if (a.ruler === "time" || a.ruler === "bars") view.ruler = a.ruler;
      if (a.track_height !== undefined) view.lane = within(a.track_height, 56, 140);
      if (["auto", "bar", "beat", "step", "second"].includes(a.snap)) view.snapTo = a.snap;
      studio.setView(view);
      if (a.snap) studio.setStudio({ snap: a.snap !== "off" });
      if (["select", "razor", "draw", "erase", "mute", "slip"].includes(a.tool)) studio.setStudio({ tool: a.tool });
      if (a.zoom !== undefined) studio.setStudio({ zoom: within(a.zoom, 1, 600) });
      if (a.loop_end !== undefined) { const start = within(a.loop_start ?? 0, 0, MAX_PROJECT_SECONDS), end = within(a.loop_end, 0, MAX_PROJECT_SECONDS); if (end && end <= start) throw new Error("סוף הלולאה חייב להיות אחרי ההתחלה."); studio.commit("לולאה", (p) => ({ ...p, loop: end ? { start, end } : null })); }
      return { ok: true };
    },
  },
  {
    name: "manage_markers", label: "מנהל סמנים", description: "מוסיף, מוחק או קופץ לסמן בציר, או מוסיף זמן ריק.", parameters: obj({ action: str("פעולה", ["add", "delete", "go", "insert_time"]), time: num("שניות"), name: str("שם הסמן"), seconds: num("כמה זמן ריק להוסיף") }, ["action"]),
    run: ({ action, time, name, seconds }) => {
      if (action === "add") studio.addMarker(within(time ?? player.playhead(), 0, MAX_PROJECT_SECONDS), name);
      else if (action === "insert_time") studio.commit("הוספת זמן", (p) => insertTime(p, within(time ?? 0, 0, MAX_PROJECT_SECONDS), within(seconds, 0.1, 600)));
      else { const marker = studio.getStudio().project.markers.find((m) => m.name === name || (time !== undefined && Math.abs(m.time - time) < 0.5)); if (!marker) throw new Error("הסמן לא נמצא."); if (action === "delete") studio.removeMarker(marker.id); else player.seek(marker.time); }
      return { markers: studio.getStudio().project.markers.map((m) => ({ name: m.name, time: m.time })) };
    },
  },
  {
    name: "export_project", label: "מייצא פרויקט", description: "stems מוריד כל ערוץ בקובץ נפרד ב-ZIP. backup מוריד גיבוי של הפרויקט שאפשר לפתוח שוב.", parameters: obj({ what: str("מה", ["stems", "backup"]), format: str("פורמט ל-stems", ["wav", "mp3"]) }, ["what"]),
    run: async ({ what, format }, { progress }) => {
      const { project } = studio.getStudio();
      if (what === "backup") { downloadBlob(await studio.busy("אורז את הפרויקט", exportProjectFile), `${project.name}.vmproject`); return { file: `${project.name}.vmproject` }; }
      const kind = EXPORT_FORMATS.find((f) => f.value === format) ?? EXPORT_FORMATS[0], stems = await studio.renderStems(kind.value, (name) => progress(name)), files = [];
      for (const [i, s] of stems.entries()) files.push({ name: `${String(i + 1).padStart(2, "0")} ${s.name.replace(/[\\/:*?"<>|]+/g, " ")}.${kind.extension}`, data: s.blob });
      downloadBlob(await createZip(files), `${project.name} - ערוצים.zip`);
      return { files: files.map((f) => f.name) };
    },
  },
];
export const patternSummary = () => studio.getStudio().project.patterns.map(describe);
