/** כלי הסוכן לסיפורים, לקולות אישיים, להנחיות אישיות ולקריינות על מוזיקה. */
import type { AgentHost, AgentTool, Schema, ToolContext } from "./types";
import { castVoices, checkStory, currentStory, emptyStory, getStories, MAX_LINES, newId, planStory, produceStory, removeStory, reviseStory, saveStory, selectStory, storyToStudio, updateStory, writeStory, type Story, type StoryLine } from "../story";
import { deleteDirection, myDirections, saveDirection } from "../myDirections";
import { DESIGN_MODELS, designVoice, keepVoice } from "../designedVoices";
import { findSound, soundBlob } from "../soundLibrary";
import { MIX_DEFAULTS, mixSource, renderMixFile } from "../mix";
import { providerOf } from "../speech";
import { permit } from "../permit";

const str = (description: string, options?: string[]): Schema => ({ type: "string", description, ...(options ? { enum: options } : {}) }), num = (description: string): Schema => ({ type: "number", description }), bool = (description: string): Schema => ({ type: "boolean", description });
const obj = (properties: Record<string, Schema>, required: string[] = []): Schema => ({ type: "object", properties, required }), list = (description: string, items: Schema): Schema => ({ type: "array", description, items });
const need = () => { const s = currentStory(); if (!s) throw new Error("אין סיפור פתוח. צור אחד עם write_story."); return s; };
const account = (h: AgentHost) => { if (!h.canCreate) throw new Error("כדי ליצור יש להתחבר לחשבון."); };
const narrator = (h: AgentHost) => (providerOf(h.voice) === "gemini" ? h.voice : h.voices.find((v) => providerOf(v.id) === "gemini")?.id ?? h.voice);
const between = (v: unknown, min: number, max: number, fallback: number) => { const n = Number(v); return v === undefined || v === null || !Number.isFinite(n) ? fallback : Math.min(max, Math.max(min, n)); };
const who = (s: Story, name: unknown) => { const v = String(name ?? "").trim(), c = s.characters.find((x) => x.name === v) ?? s.characters.find((x) => x.name.includes(v) && v.length > 1); if (!c) throw new Error(`אין דמות בשם "${v}". הדמויות: ${s.characters.map((x) => x.name).join(", ")}.`); return c; };
const voiceOf = (h: AgentHost, value: unknown) => { const v = String(value).trim(), hit = h.voices.find((x) => x.id === v) ?? h.voices.find((x) => x.name === v || x.id.toLowerCase() === v.toLowerCase()) ?? h.voices.find((x) => x.name.includes(v)); if (!hit) throw new Error(`הקול "${v}" לא נמצא. קרא ל-list_options עם category=voices.`); return hit.id; };
const show = (s: Story, h: AgentHost) => ({
  title: s.title, characters: s.characters.map((c) => ({ name: c.name, role: c.role, style: c.style, gender: c.gender, voice: h.voices.find((v) => v.id === c.voice)?.name ?? c.voice })),
  lines: s.lines.map((l, i) => ({ n: i + 1, ...(l.kind === "speech" ? { who: s.characters.find((c) => c.id === l.who)?.name, text: l.text, ...(l.style ? { style: l.style } : {}) } : l.kind === "sound" ? { sound: l.name, under: l.under } : { pause: l.seconds }) })),
  music: s.music?.name ?? null, estimated_seconds: Math.round(planStory(s).seconds),
});
const finish = (h: AgentHost, s: Story) => { if (h.page !== "/story") h.navigate("/story"); return show(s, h); };

export const creativeTools: AgentTool[] = [
  {
    name: "write_story", label: "כותב סיפור", description: "כותב סיפור שמע חדש עם דמויות, קול לכל דמות וצלילים, ופותח אותו בעמוד הסיפורים. אינו מפיק אודיו: אחרי שהמשתמש מרוצה קרא ל-produce_story.",
    parameters: obj({ idea: str("הרעיון, הדמויות והדגשים של המשתמש"), genre: str("סוג, למשל הרפתקה או משל ונמשל"), audience: str("קהל יעד"), minutes: num("אורך בדקות, 1 עד 20. ברירת מחדל 4"), characters: num("מספר דמויות מלבד המספר") }, ["idea"]),
    run: async (a, { host, signal, progress }) => { const h = host(); account(h); progress("כותב את הסיפור"); const s = await writeStory({ idea: String(a.idea), genre: String(a.genre || "הרפתקה"), audience: String(a.audience || "כל המשפחה"), minutes: between(a.minutes, 1, 20, 4), cast: a.characters ? between(a.characters, 1, 10, 3) : undefined }, h.voices, narrator(h), { ...h.apiOpts, signal }); return finish(host(), saveStory(s)); },
  },
  { name: "get_story", label: "קורא את הסיפור", description: "מחזיר את הסיפור הפתוח: דמויות, קולות ושורות ממוספרות, ואת שמות שאר הסיפורים.", parameters: obj({}), run: (_a, { host }) => ({ ...show(need(), host()), other_stories: getStories().stories.filter((s) => s.id !== getStories().current).map((s) => s.title) }) },
  {
    name: "revise_story", label: "משנה את העלילה", description: "שינוי חופשי בסיפור הפתוח: עלילה, דמות חדשה עם שורות, סגנון, קיצור או הארכה. לשינוי נקודתי בשורה או בדמות עדיף edit_story, שאינו מנצל מכסה.", parameters: obj({ request: str("השינוי המבוקש") }, ["request"]),
    run: async ({ request }, { host, signal, progress }) => { const h = host(); account(h); progress("משכתב"); return finish(host(), saveStory(await reviseStory(need(), String(request), h.voices, narrator(h), { ...h.apiOpts, signal }))); },
  },
  {
    name: "edit_story", label: "עורך את הסיפור", description: "עריכה מדויקת של הסיפור הפתוח. הפעולות מתבצעות לפי הסדר, ומספרי השורות הם אלה שהיו לפני הקריאה. set_character יוצר דמות אם אינה קיימת.",
    parameters: obj({ actions: list("הפעולות", obj({ do: str("פעולה", ["set_character", "remove_character", "set_line", "add_line", "remove_line", "set_music", "remove_music", "set_title", "set_gap"]), line: num("מספר השורה. ב-add_line: השורה שאחריה להוסיף, 0 להתחלה, חסר לסוף"), name: str("שם הדמות, או השם החדש של הסיפור"), rename: str("שם חדש לדמות"), role: str("תפקיד בעלילה"), voice: str("שם או מזהה קול"), gender: str("מין הקול", ["male", "female", "neutral"]), style: str("איך הדמות מדברת, או איך לומר את השורה"), text: str("הטקסט של השורה"), sound: str("צליל או מנגינה מהמאגר"), under: bool("הצליל נשמע ברקע"), pause: num("הפסקה בשניות"), volume: num("עוצמה 0 עד 100"), seconds: num("הפוגה בין שורות") }, ["do"])) }, ["actions"]),
    run: async ({ actions }, { host }) => {
      const h = host(); let s = structuredClone(need()); const original = s.lines.map((l) => l.id), at = (n: unknown) => { const id = original[Number(n) - 1], i = s.lines.findIndex((l) => l.id === id); if (i < 0) throw new Error(`אין שורה ${String(n)}.`); return i; };
      for (const a of (Array.isArray(actions) ? actions : []).slice(0, 100)) {
        if (a.do === "set_title") s.title = String(a.name || s.title).slice(0, 100);
        else if (a.do === "set_gap") s.gap = between(a.seconds, 0, 3, s.gap);
        else if (a.do === "set_character") {
          let c = s.characters.find((x) => x.name === String(a.name ?? "").trim());
          if (!c) { if (!String(a.name ?? "").trim()) throw new Error("חסר שם לדמות."); if (s.characters.length >= 20) throw new Error("אפשר עד 20 דמויות."); c = { id: newId(), name: String(a.name).trim().slice(0, 40), role: "", style: "", gender: a.gender ?? "neutral", voice: "" }; s.characters.push(c); }
          if (a.rename) c.name = String(a.rename).slice(0, 40); if (a.role !== undefined) c.role = String(a.role).slice(0, 300); if (a.style !== undefined) c.style = String(a.style).slice(0, 300); if (["male", "female", "neutral"].includes(a.gender)) c.gender = a.gender; if (a.voice) c.voice = voiceOf(h, a.voice);
          if (!c.voice) s.characters = castVoices(s.characters, h.voices, narrator(h));
        } else if (a.do === "remove_character") { const c = who(s, a.name); if (s.characters.length < 2) throw new Error("בסיפור צריכה להיות לפחות דמות אחת."); const heir = s.characters.find((x) => x.id !== c.id)!; s.characters = s.characters.filter((x) => x.id !== c.id); s.lines = s.lines.map((l) => (l.kind === "speech" && l.who === c.id ? { ...l, who: heir.id } : l)); }
        else if (a.do === "remove_line") s.lines.splice(at(a.line), 1);
        else if (a.do === "set_line") { const i = at(a.line), l = s.lines[i]; if (l.kind === "speech") s.lines[i] = { ...l, ...(a.text ? { text: String(a.text).slice(0, 6000) } : {}), ...(a.name ? { who: who(s, a.name).id } : {}), ...(a.style !== undefined ? { style: String(a.style).slice(0, 200) } : {}) }; else if (l.kind === "sound") s.lines[i] = { ...l, ...(a.volume !== undefined ? { volume: between(a.volume, 0, 150, 80) / 100 } : {}), ...(a.under !== undefined ? { under: !!a.under } : {}) }; else s.lines[i] = { ...l, seconds: between(a.pause, 0.1, 10, l.seconds) }; }
        else if (a.do === "add_line") {
          if (s.lines.length >= MAX_LINES) throw new Error(`אפשר עד ${MAX_LINES} שורות.`);
          let made: StoryLine;
          if (a.sound) { const x = await findSound(String(a.sound)); if (!x) throw new Error(`לא נמצא במאגר צליל שמתאים ל"${a.sound}".`); made = { id: newId(), kind: "sound", sound: x.id, name: x.name, under: a.under ?? x.seconds > 4, volume: between(a.volume, 0, 150, x.seconds > 4 ? 45 : 80) / 100 }; }
          else if (a.pause) made = { id: newId(), kind: "pause", seconds: between(a.pause, 0.1, 10, 1) };
          else { if (!String(a.text ?? "").trim()) throw new Error("חסר טקסט לשורה."); made = { id: newId(), kind: "speech", who: a.name ? who(s, a.name).id : s.characters[0].id, text: String(a.text).slice(0, 6000), ...(a.style ? { style: String(a.style).slice(0, 200) } : {}) }; }
          s.lines.splice(a.line === undefined ? s.lines.length : Number(a.line) <= 0 ? 0 : at(a.line) + 1, 0, made);
        } else if (a.do === "set_music") { const x = a.sound ? await findSound(String(a.sound), "music") ?? await findSound(String(a.sound)) : null; if (a.sound && !x) throw new Error(`לא נמצאה במאגר מנגינה שמתאימה ל"${a.sound}".`); const base = x ? { sound: x.id, name: x.name } : s.music; if (base) s.music = { sound: base.sound, name: base.name, volume: between(a.volume, 0, 100, (s.music?.volume ?? 0.4) * 100) / 100 }; }
        else if (a.do === "remove_music") s.music = null;
        else throw new Error(`הפעולה ${String(a.do)} אינה מוכרת.`);
      }
      s = updateStory(s.id, () => s);
      return finish(host(), s);
    },
  },
  {
    name: "produce_story", label: "מפיק את הסיפור", description: "מפיק את הסיפור הפתוח בכל הקולות. to=library יוצר קובץ אחד בספרייה, to=studio פותח פרויקט באולפן עם ערוץ לכל דמות.", parameters: obj({ to: str("יעד", ["library", "studio"]) }),
    run: async ({ to }, ctx: ToolContext) => {
      const { host, signal, progress } = ctx, h = host(), s = need(); account(h);
      const problem = checkStory(s, h.apiOpts); if (problem) throw new Error(problem);
      const opts = { ...h.apiOpts, signal, onProgress: (p: { message: string; fraction?: number }) => progress(p.message, p.fraction) };
      if (to === "studio") { await storyToStudio(s, opts); host().navigate("/editor"); return { opened: "studio", title: s.title }; }
      const made = await produceStory(s, opts), track = await host().addTrack(made); updateStory(s.id, (x) => ({ ...x, track: track.id })); ctx.show?.(track.id);
      return { library_id: track.id.slice(0, 8), title: s.title, duration: Math.round(made.duration) };
    },
  },
  {
    name: "manage_stories", label: "מנהל סיפורים", description: "פתיחת סיפור לפי שם, סיפור ריק חדש או מחיקה (באישור המשתמש).", parameters: obj({ action: str("פעולה", ["open", "new", "delete"]), title: str("שם הסיפור") }, ["action"]),
    run: async ({ action, title }, ctx) => {
      const h = ctx.host(); if (action === "new") return finish(h, saveStory(emptyStory(narrator(h), title ? String(title).slice(0, 100) : undefined)));
      const found = getStories().stories.find((s) => s.title === title) ?? getStories().stories.find((s) => title && s.title.includes(String(title))); if (!found) throw new Error("הסיפור לא נמצא.");
      if (action === "delete") { if (!await ctx.confirm(`למחוק את הסיפור "${found.title}"? ההקלטות בספרייה יישארו.`)) throw new Error("המשתמש לא אישר את המחיקה."); removeStory(found.id); return { deleted: found.title }; }
      selectStory(found.id); return finish(h, found);
    },
  },
  {
    name: "design_voice", label: "מעצב קול", description: "יוצר ב-Gemini קול אישי לפי תיאור ושומר אותו ברשימת הקולות. התיאור קובע מי מדבר (גיל, גוון, אופי, קצב), לא מה נאמר. דורש אישור.", parameters: obj({ name: str("שם קצר לקול"), description: str("תיאור הקול, משפט עד ארבעה"), gender: str("מין הקול", ["male", "female", "neutral"]) }, ["name", "description", "gender"]),
    run: async ({ name, description, gender }, ctx) => {
      const h = ctx.host(); account(h); if (!h.apiOpts.currentApiKey) throw new Error("אין מפתח Gemini.");
      if (!await ctx.confirm(`ליצור ב-Gemini את הקול "${name}"?\n\n${description}\n\nהקול יישמר בחשבון Google של המפתח. במפתח בתשלום ייתכן חיוב קטן.`)) throw new Error("המשתמש לא אישר.");
      await permit("narration");
      const made = { name: String(name).slice(0, 60), prompt: String(description).slice(0, 2000), gender: ["male", "female"].includes(gender) ? gender : "neutral" } as const, voice = keepVoice(await designVoice({ ...made, model: DESIGN_MODELS[0] }, { ...h.apiOpts, signal: ctx.signal }), made);
      return { voice: voice.id, name: voice.name, note: "אפשר לבחור בו עם set_voice_and_style או בדמות בסיפור." };
    },
  },
  {
    name: "my_directions", label: "מנהל הנחיות אישיות", description: "ההנחיות הקוליות האישיות של המשתמש, שבהן משתמשים בטקסט בסוגריים מרובעים. save יוצר או מעדכן.", parameters: obj({ action: str("פעולה", ["list", "save", "delete"]), name: str("שם ההנחיה, מילה עד שלוש"), instruction: str("איך לומר, למשל: בקול נמוך ואיטי, כמו מגלה סוד") }, ["action"]),
    run: async ({ action, name, instruction }, ctx) => {
      const found = myDirections().find((d) => d.name === String(name ?? "").trim());
      if (action === "save") saveDirection({ ...(found ? { id: found.id } : {}), name: String(name ?? ""), style: String(instruction ?? "") });
      else if (action === "delete") { if (!found) throw new Error("ההנחיה לא נמצאה."); if (!await ctx.confirm(`למחוק את ההנחיה [${found.name}]?`)) throw new Error("המשתמש לא אישר."); deleteDirection(found.id); }
      return myDirections();
    },
  },
  {
    name: "mix_with_music", label: "משלב קריינות במוזיקה", description: "מחבר הקלטה מהספרייה עם מוזיקה שיורדת לבד בזמן הדיבור, ושומר קובץ מוכן. לעריכה מפורטת עדיף האולפן.", parameters: obj({ recording: str("מזהה או שם ההקלטה"), music: str("הקלטת מוזיקה מהספרייה, או שם מנגינה מהמאגר"), duck_db: num("כמה להנמיך, 0 עד 30"), music_percent: num("עוצמת המוזיקה, 0 עד 150"), attack: num("זמן הירידה בשניות"), release: num("זמן החזרה בשניות"), sensitivity: num("רגישות לדיבור 0 עד 100"), intro: num("שניות מוזיקה לפני הדיבור"), outro: num("שניות אחרי הדיבור"), title: str("שם") }, ["recording", "music"]),
    run: async (a, ctx) => {
      const { host, signal, progress } = ctx, h = host(), pick = (v: unknown) => { const q = String(v).trim(); return h.tracks.find((t) => q.length >= 4 && t.id.startsWith(q)) ?? h.tracks.find((t) => t.title === q) ?? h.tracks.find((t) => q.length > 2 && t.title.includes(q)); };
      const voice = pick(a.recording); if (!voice) throw new Error("ההקלטה לא נמצאה בספרייה.");
      const own = pick(a.music), sound = own ? null : await findSound(String(a.music), "music") ?? await findSound(String(a.music)); if (!own && !sound) throw new Error("המוזיקה לא נמצאה.");
      const d = MIX_DEFAULTS, settings = { ...d, duck: between(a.duck_db, 0, 30, d.duck), music: between(a.music_percent, 0, 150, d.music * 100) / 100, attack: between(a.attack, 0.05, 2, d.attack), release: between(a.release, 0.1, 5, d.release), sensitivity: between(a.sensitivity, 0, 100, 50) / 100, intro: between(a.intro, 0, 30, d.intro), outro: between(a.outro, 0, 30, d.outro) };
      progress("קורא את הקבצים");
      const sources = await Promise.all([mixSource({ blob: voice.blob, name: voice.title }, "narration"), mixSource({ blob: own?.blob ?? await soundBlob(sound!.id), name: own?.title ?? sound!.name }, "music")]);
      const { blob, duration } = await renderMixFile(sources[0], sources[1], settings, { format: "mp3", signal, onProgress: progress }), saved = await host().addTrack({ blob, duration, title: String(a.title || `${voice.title} עם מוזיקה`).slice(0, 80), voice: "מיקס", style: "", kind: "mix" });
      ctx.show?.(saved.id); return { library_id: saved.id.slice(0, 8), duration: Math.round(duration) };
    },
  },
];
