import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDown, ArrowUp, AudioLines, BookHeart, Clock, Copy, Loader2, Music, Play, Plus, Sparkles, Trash2, Undo2, UserPlus, Volume2, Wand2, X } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { useAiAction } from "../lib/useAiAction";
import { useVoices } from "../hooks/useVoices";
import { quotaNotice, providerOf } from "../lib/speech";
import { AUDIENCES, castVoices, checkStory, currentStory, emptyStory, GENRES, MAX_CHARACTERS, MAX_LINES, narrateLine, NARRATOR, newId, planStory, produceStory, removeStory, reviseStory, saveStory, selectStory, storyScript, storyToStudio, updateStory, useStories, writeStory, type Story as StoryData, type StoryCharacter, type StoryLine } from "../lib/story";
import type { Sound, SoundCategory } from "../lib/soundLibrary";
import AudioPlayer from "../components/AudioPlayer";
import ScriptField from "../components/ScriptField";
import SoundPicker from "../components/SoundPicker";
import { ForecastCard } from "../components/SpeechTools";
import TrackCard from "../components/TrackCard";
import VoicePicker from "../components/VoicePicker";
import { Empty, PageHeader, Working } from "../components/ui";

const MUSIC: SoundCategory[] = ["music", "jingles", "ambience", "nature"];
const COLORS = ["rgb(var(--brand))", "rgb(var(--ok))", "#e0a32e", "rgb(var(--danger))", "#4aa8d8", "rgb(var(--mute))"];
const colorOf = (story: StoryData, id: string) => COLORS[Math.max(0, story.characters.findIndex((c) => c.id === id)) % COLORS.length];
const IDEAS = ["ילד מוצא מפתח ישן בחצר, ואף אחד לא יודע מה הוא פותח", "סנדלר עני שמתקן נעליים בחינם, ויום אחד הכול משתנה", "שני אחים מתחרים מי יעזור יותר, בלי שהשני ידע", "הרכבת נעצרת באמצע המדבר, והנוסעים צריכים לשתף פעולה"];
const TWISTS = ["הוסף תפנית מפתיעה לקראת הסוף", "הוסף דמות מצחיקה", "חזק את המתח באמצע", "קצר ברבע בלי לפגוע בעלילה", "הוסף צלילים שמתאימים לסצנות", "סיים במסר ברור"];

const Line = memo(function Line({ story, line, index, count, busy, playing, url, act }: { story: StoryData; line: StoryLine; index: number; count: number; busy: boolean; playing: boolean; url?: string; act: (type: "change" | "remove" | "up" | "down" | "copy" | "listen", line: StoryLine) => void }) {
  const tools = (
    <div className="flex shrink-0 items-center">
      {line.kind === "speech" && <button type="button" className="btn-icon !size-8" disabled={busy || !line.text.trim()} onClick={() => act("listen", line)} title="השמעת השורה" aria-label={`השמעת שורה ${index + 1}`}>{playing ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} className="-scale-x-100" />}</button>}
      <button type="button" className="btn-icon !size-8" disabled={!index} onClick={() => act("up", line)} title="למעלה" aria-label={`העברת שורה ${index + 1} למעלה`}><ArrowUp size={15} /></button>
      <button type="button" className="btn-icon !size-8" disabled={index === count - 1} onClick={() => act("down", line)} title="למטה" aria-label={`העברת שורה ${index + 1} למטה`}><ArrowDown size={15} /></button>
      <button type="button" className="btn-icon !size-8" onClick={() => act("copy", line)} title="שכפול" aria-label={`שכפול שורה ${index + 1}`}><Copy size={14} /></button>
      <button type="button" className="btn-icon !size-8 hover:!text-danger" onClick={() => act("remove", line)} title="מחיקה" aria-label={`מחיקת שורה ${index + 1}`}><Trash2 size={15} /></button>
    </div>
  );
  if (line.kind === "pause") return <li className="flex flex-wrap items-center gap-2 rounded-lg bg-soft/60 px-3 py-1.5 text-sm text-mute"><Clock size={15} /><label className="flex items-center gap-2">הפסקה של<input type="number" min={0.1} max={10} step={0.1} className="field !w-20 !py-1" value={line.seconds} onChange={(e) => act("change", { ...line, seconds: Math.min(10, Math.max(0.1, Number(e.target.value) || 0.1)) })} />שניות</label><span className="ms-auto">{tools}</span></li>;
  if (line.kind === "sound") return <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-soft/60 px-3 py-1.5 text-sm"><Volume2 size={15} className="text-brand" /><b className="text-ink">{line.name}</b><label className="flex cursor-pointer items-center gap-1.5 text-mute"><input type="checkbox" className="size-4 accent-brand" checked={line.under} onChange={(e) => act("change", { ...line, under: e.target.checked })} />ברקע</label><label className="flex items-center gap-1.5 text-mute">עוצמה<input type="range" className="w-20 accent-brand" min={0} max={1.5} step={0.05} value={line.volume} aria-label={`עוצמת ${line.name}`} onChange={(e) => act("change", { ...line, volume: Number(e.target.value) })} /></label><span className="ms-auto">{tools}</span></li>;
  return (
    <li className="rounded-xl border border-line p-2.5 ps-3" style={{ borderInlineStartWidth: 4, borderInlineStartColor: colorOf(story, line.who) }} data-testid="story-line">
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <select className="field !w-auto !py-1.5 text-sm font-bold" value={line.who} aria-label={`הדמות בשורה ${index + 1}`} onChange={(e) => act("change", { ...line, who: e.target.value })}>{story.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <input className="field min-w-32 !w-auto flex-1 !py-1.5 text-sm" value={line.style ?? ""} maxLength={200} placeholder="איך לומר (לא חובה)" aria-label={`הגשה בשורה ${index + 1}`} onChange={(e) => act("change", { ...line, style: e.target.value })} />
        <span className="ms-auto">{tools}</span>
      </div>
      <ScriptField value={line.text} rows={Math.min(8, Math.max(2, Math.ceil(line.text.length / 70)))} maxLength={6000} aria-label={`הטקסט בשורה ${index + 1}`} placeholder="מה נאמר כאן" onChange={(e) => act("change", { ...line, text: e.target.value })} />
      {url && <div className="mt-2"><AudioPlayer id={`story-line-${line.id}`} src={url} title={`שורה ${index + 1}`} compact /></div>}
    </li>
  );
});

export default function Story() {
  const store = useAppStore(), { canCreate } = useAuth(), { apiOpts } = store, toast = useToast(), navigate = useNavigate(), { stories, current } = useStories(), story = stories.find((s) => s.id === current) ?? null;
  const gemini = useVoices("gemini"), eleven = useVoices("elevenlabs"), voices = useMemo(() => [...gemini.voices, ...(apiOpts.elevenKey ? eleven.voices : [])], [gemini.voices, eleven.voices, apiOpts.elevenKey]);
  const { loadingKey, progress, setProgress, run, cancel } = useAiAction("story"), busy = loadingKey !== null;
  const [idea, setIdea] = useState(""), [genre, setGenre] = useState(GENRES[0]), [audience, setAudience] = useState(AUDIENCES[3]), [minutes, setMinutes] = useState(4), [cast, setCast] = useState(0), [request, setRequest] = useState("");
  const [undo, setUndo] = useState<StoryData | null>(null), [picking, setPicking] = useState<"music" | "sound" | null>(null), [open, setOpen] = useState<string | null>(null), [heard, setHeard] = useState<Record<string, { url: string; key: string }>>({}), urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  useEffect(() => { if (story) { setIdea(story.idea); setGenre(story.genre || GENRES[0]); setAudience(story.audience || AUDIENCES[3]); } setUndo(null); setOpen(null); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [current]);
  const narratorVoice = providerOf(store.voice) === "gemini" ? store.voice : gemini.voices[0]?.id ?? "";
  const edit = (change: (s: StoryData) => StoryData) => { if (!current) return; try { updateStory(current, change); } catch (error) { toast((error as Error).message); } };
  const fresh = () => saveStory(emptyStory(narratorVoice));
  const ready = (ai = true) => { if (!canCreate) { navigate("/login", { state: { from: "/story" } }); return false; } if (ai && !apiOpts.currentApiKey) { toast("לכתיבה בעזרת AI יש להוסיף מפתח Gemini"); navigate("/settings/keys"); return false; } return true; };

  const write = () => {
    if (!ready()) return;
    if (story && story.lines.some((l) => l.kind === "speech" && l.text.trim()) && !window.confirm(`לכתוב מחדש את "${story.title}"? אפשר יהיה לחזור לנוסח הקודם. לסיפור נפרד לחצו קודם על "סיפור חדש".`)) return;
    void run("write", (signal) => writeStory({ idea: idea.trim(), genre, audience, minutes, cast: cast || undefined, base: story ?? undefined }, voices, narratorVoice, { ...apiOpts, signal }), (next) => { setUndo(story); saveStory(next); });
  };
  const revise = (text: string) => { if (!story || !text.trim() || !ready()) return; void run("revise", (signal) => reviseStory(story, text.trim(), voices, narratorVoice, { ...apiOpts, signal }), (next) => { setUndo(story); setRequest(""); saveStory(next); toast("הסיפור עודכן", "success"); }); };
  const lineKey = (s: StoryData, l: Extract<StoryLine, { kind: "speech" }>) => { const c = s.characters.find((x) => x.id === l.who); return [l.text, l.style, c?.voice, c?.style].join("|"); };
  const latest = useRef<(type: "change" | "remove" | "up" | "down" | "copy" | "listen", line: StoryLine) => void>(() => undefined);
  latest.current = (type, line) => {
    if (type === "listen") { if (story && line.kind === "speech" && ready(false)) void run(`line-${line.id}`, (signal) => narrateLine(story, line, { ...apiOpts, signal }), (r) => { const url = URL.createObjectURL(r.blob); urls.current.push(url); setHeard((h) => ({ ...h, [line.id]: { url, key: lineKey(story, line) } })); }); return; }
    edit((s) => {
      const lines = [...s.lines], i = lines.findIndex((l) => l.id === line.id); if (i < 0) return s;
      if (type === "change") lines[i] = line; else if (type === "remove") lines.splice(i, 1); else if (type === "copy") { if (lines.length < MAX_LINES) lines.splice(i + 1, 0, { ...line, id: newId() }); } else { const j = i + (type === "up" ? -1 : 1); if (lines[j]) [lines[i], lines[j]] = [lines[j], lines[i]]; }
      return { ...s, lines };
    });
  };
  const act = useRef((...args: Parameters<typeof latest.current>) => latest.current(...args)).current;
  const add = (line: StoryLine) => edit((s) => { if (s.lines.length >= MAX_LINES) { toast(`אפשר עד ${MAX_LINES} שורות בסיפור`); return s; } return { ...s, lines: [...s.lines, line] }; });
  // שורה חדשה עוברת לדמות שדיברה לפני הקודמת, כי כך נראה דו-שיח.
  const addSpeech = () => { if (!story) return; const said = story.lines.flatMap((l) => (l.kind === "speech" ? [l.who] : [])), last = said[said.length - 1]; add({ id: newId(), kind: "speech", who: [...said].reverse().find((w) => w !== last) ?? story.characters.find((c) => c.id !== last)?.id ?? story.characters[0].id, text: "" }); };
  const character = (id: string, patch: Partial<StoryCharacter>) => edit((s) => ({ ...s, characters: s.characters.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  const addCharacter = () => { if (!story || story.characters.length >= MAX_CHARACTERS) return; const made: StoryCharacter = { id: newId(), name: `דמות ${story.characters.length}`, role: "", style: "", gender: "male", voice: "" }; edit((s) => ({ ...s, characters: castVoices([...s.characters, made], voices, narratorVoice) })); setOpen(made.id); };
  const dropCharacter = (c: StoryCharacter) => {
    if (!story || story.characters.length < 2) return toast("בסיפור צריכה להיות לפחות דמות אחת");
    const used = story.lines.filter((l) => l.kind === "speech" && l.who === c.id).length, heir = story.characters.find((x) => x.id !== c.id)!;
    if (used && !window.confirm(`ל"${c.name}" יש ${used} שורות. הן יעברו אל "${heir.name}". להמשיך?`)) return;
    edit((s) => ({ ...s, characters: s.characters.filter((x) => x.id !== c.id), lines: s.lines.map((l) => (l.kind === "speech" && l.who === c.id ? { ...l, who: heir.id } : l)) }));
  };
  const recast = () => edit((s) => ({ ...s, characters: castVoices(s.characters.map((c) => (c.name === NARRATOR ? c : { ...c, voice: "" })), voices, narratorVoice) }));
  const pickSound = (x: Sound) => { if (picking === "music") edit((s) => ({ ...s, music: { sound: x.id, name: x.name, volume: s.music?.volume ?? 0.4 } })); else add({ id: newId(), kind: "sound", sound: x.id, name: x.name, under: x.seconds > 4, volume: x.seconds > 4 ? 0.45 : 0.8 }); setPicking(null); };

  const plan = useMemo(() => (story ? planStory(story) : null), [story]);
  const produce = async (to: "file" | "studio") => {
    if (!story || !ready(false)) return;
    const problem = checkStory(story, apiOpts); if (problem) { toast(problem); if (problem.startsWith("חסר מפתח")) navigate("/settings/keys"); return; }
    const mine = { requests: 0, letters: 0 }; for (const l of story.lines) if (l.kind === "speech" && providerOf(story.characters.find((c) => c.id === l.who)?.voice ?? "") === "gemini") { mine.requests++; mine.letters += l.text.length; }
    const notice = mine.requests ? await quotaNotice("gemini", mine, apiOpts).catch(() => null) : null;
    if (notice?.level === "blocked" && !window.confirm(`${notice.text}\n\nשורות שכבר הופקו לא ינצלו מכסה. להמשיך?`)) return;
    if (to === "studio") return void run("studio", (signal) => storyToStudio(story, { ...apiOpts, signal, onProgress: setProgress }), () => navigate("/editor"));
    void run("produce", (signal) => produceStory(story, { ...apiOpts, signal, onProgress: setProgress }), async (made) => { const track = await store.addTrack(made); if (currentStory()) updateStory(story.id, (s) => ({ ...s, track: track.id })); toast("הסיפור מוכן ונשמר בספרייה", "success"); });
  };
  const track = store.tracks.find((t) => t.id === story?.track), making = loadingKey === "produce" || loadingKey === "studio";

  return (
    <>
      <PageHeader title="סיפורים" text="כותבים סיפור או נותנים ל-AI לכתוב, בוחרים קול לכל דמות, ומקבלים הקלטה אחת עם צלילים ומוזיקה."
        actions={<>{stories.length > 1 && <select className="field !w-auto max-w-56" aria-label="הסיפורים שלי" value={current ?? ""} disabled={busy} onChange={(e) => selectStory(e.target.value)}>{stories.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>}<button className="btn btn-quiet" disabled={busy} onClick={fresh}><Plus size={16} />סיפור חדש</button></>} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <section className="card space-y-4" aria-label="כתיבת סיפור" data-guide="story.idea">
            <div><label className="label" htmlFor="story-idea">על מה הסיפור?</label><textarea id="story-idea" className="field resize-y !leading-7" rows={2} maxLength={3000} value={idea} onChange={(e) => setIdea(e.target.value)} placeholder={IDEAS[0]} />
              {!idea && <div className="mt-2 flex flex-wrap gap-1.5">{IDEAS.map((x) => <button key={x} type="button" className="btn btn-quiet !min-h-8 !px-2.5 !py-1 text-start text-xs" onClick={() => setIdea(x)}>{x}</button>)}</div>}</div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label><span className="label">סוג</span><select className="field" value={genre} onChange={(e) => setGenre(e.target.value)}>{GENRES.map((g) => <option key={g}>{g}</option>)}</select></label>
              <label><span className="label">קהל</span><select className="field" value={audience} onChange={(e) => setAudience(e.target.value)}>{AUDIENCES.map((g) => <option key={g}>{g}</option>)}</select></label>
              <label><span className="label">אורך</span><select className="field" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>{[1, 2, 4, 7, 10, 15].map((m) => <option key={m} value={m}>{m === 1 ? "כדקה" : `כ-${m} דקות`}</option>)}</select></label>
              <label><span className="label">דמויות</span><select className="field" value={cast} onChange={(e) => setCast(Number(e.target.value))}><option value={0}>לפי העלילה</option>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} והמספר</option>)}</select></label>
            </div>
            {loadingKey === "write" ? <Working progress={progress} onCancel={cancel} label="כותב את הסיפור" /> : <button className={`btn w-full ${story?.lines.length ? "btn-quiet" : "btn-primary"}`} disabled={busy} onClick={write}><Sparkles size={17} />{story?.lines.some((l) => l.kind === "speech" && l.text) ? "כתיבה מחדש" : "כתיבת הסיפור"}</button>}
          </section>
          {!story ? <Empty icon={BookHeart} title="עוד אין סיפור" text="תארו רעיון למעלה, או התחילו מדף ריק וכתבו בעצמכם." action={<button className="btn btn-outline" onClick={fresh}>דף ריק</button>} /> : (
            <section className="card space-y-4" aria-label="הסיפור" data-guide="story.lines">
              <div className="flex items-center gap-2"><input className="field !text-lg font-bold" maxLength={100} value={story.title} aria-label="שם הסיפור" onChange={(e) => edit((s) => ({ ...s, title: e.target.value }))} />{undo && <button className="btn btn-quiet shrink-0" disabled={busy} onClick={() => { saveStory(undo); setUndo(null); }}><Undo2 size={16} />הנוסח הקודם</button>}<button className="btn-icon shrink-0 hover:!text-danger" disabled={busy} onClick={() => { if (window.confirm(`למחוק את "${story.title}"? ההקלטות בספרייה יישארו.`)) removeStory(story.id); }} title="מחיקת הסיפור" aria-label="מחיקת הסיפור"><Trash2 size={17} /></button></div>
              <div className="rounded-xl bg-soft/60 p-3">
                <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); revise(request); }}><input className="field" value={request} maxLength={1000} onChange={(e) => setRequest(e.target.value)} placeholder="בקשת שינוי, למשל: הסבא יגלה את הסוד רק בסוף" aria-label="בקשת שינוי בסיפור" /><button className="btn btn-quiet shrink-0" disabled={busy || !request.trim()}>{loadingKey === "revise" ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}שינוי</button></form>
                <div className="mt-2 flex flex-wrap gap-1.5">{TWISTS.map((t) => <button key={t} type="button" disabled={busy} className="rounded-md bg-surface px-2 py-1 text-xs text-ink transition-colors hover:bg-line disabled:opacity-50" onClick={() => revise(t)}>{t}</button>)}</div>
              </div>
              <ul className="space-y-2">{story.lines.map((l, i) => { const h = heard[l.id]; return <Line key={l.id} story={story} line={l} index={i} count={story.lines.length} busy={busy} playing={loadingKey === `line-${l.id}`} url={h && l.kind === "speech" && h.key === lineKey(story, l) ? h.url : undefined} act={act} />; })}</ul>
              <div className="flex flex-wrap gap-2"><button className="btn btn-quiet" onClick={addSpeech}><Plus size={16} />שורת דיבור</button><button className="btn btn-quiet" onClick={() => setPicking("sound")}><Volume2 size={16} />צליל</button><button className="btn btn-quiet" onClick={() => add({ id: newId(), kind: "pause", seconds: 1 })}><Clock size={16} />הפסקה</button><button className="btn btn-quiet ms-auto" onClick={() => void navigator.clipboard.writeText(storyScript(story)).then(() => toast("הסיפור הועתק", "success"), () => toast("לא ניתן להעתיק"))}><Copy size={15} />העתקה</button></div>
            </section>)}
        </div>
        {story && <div className="min-w-0 space-y-5">
          <section className="card space-y-3" aria-label="דמויות" data-guide="story.characters">
            <div className="flex items-center justify-between gap-2"><h2 className="font-bold text-ink">דמויות</h2><div className="flex gap-1"><button className="btn btn-quiet !min-h-9 !px-3 text-xs" onClick={recast} title="קול אחר לכל דמות, לפי המין שלה">חלוקת קולות</button><button className="btn btn-quiet !min-h-9 !px-3 text-xs" onClick={addCharacter}><UserPlus size={15} />דמות</button></div></div>
            {!apiOpts.currentApiKey && !apiOpts.elevenKey && <p className="text-sm text-mute">להפקה נדרש מפתח. <Link to="/settings/keys" className="font-bold text-brand underline">הוספת מפתח</Link></p>}
            <ul className="space-y-2">{story.characters.map((c) => { const n = story.lines.filter((l) => l.kind === "speech" && l.who === c.id).length, on = open === c.id; return (
              <li key={c.id} className="rounded-xl border border-line" data-testid="story-character">
                <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : c.id)} className="flex w-full items-center gap-2.5 p-3 text-start"><span className="grid size-9 shrink-0 place-items-center rounded-full font-bold text-onbrand" style={{ background: colorOf(story, c.id) }}>{c.name.trim().slice(0, 1)}</span><span className="min-w-0 flex-1"><b className="block truncate text-ink">{c.name}</b><span className="block truncate text-xs text-mute">{voices.find((v) => v.id === c.voice)?.name ?? "ללא קול"}{c.style && `, ${c.style}`}</span></span><span className="shrink-0 text-xs text-mute">{n === 1 ? "שורה אחת" : `${n} שורות`}</span></button>
                {on && <div className="space-y-3 border-t border-line p-3">
                  <div className="grid grid-cols-2 gap-2"><label><span className="label">שם</span><input className="field" maxLength={40} value={c.name} onChange={(e) => character(c.id, { name: e.target.value })} /></label><label><span className="label">מין הקול</span><select className="field" value={c.gender} onChange={(e) => character(c.id, { gender: e.target.value as StoryCharacter["gender"] })}><option value="male">גברי</option><option value="female">נשי</option><option value="neutral">לא חשוב</option></select></label></div>
                  <VoicePicker label="קול" voices={voices} loading={gemini.loading || eleven.loading} value={c.voice} onChange={(voice) => character(c.id, { voice })} />
                  <label className="block"><span className="label">איך הדמות מדברת</span><input className="field" maxLength={300} value={c.style} placeholder="למשל: איטי, חכם, עם חיוך" onChange={(e) => character(c.id, { style: e.target.value })} /></label>
                  <label className="block"><span className="label">תפקיד בעלילה</span><input className="field" maxLength={300} value={c.role} placeholder="למשל: הסבא ששומר את הסוד" onChange={(e) => character(c.id, { role: e.target.value })} /></label>
                  <button type="button" className="btn btn-quiet w-full text-danger" onClick={() => dropCharacter(c)}><Trash2 size={15} />הסרת הדמות</button></div>}
              </li>); })}</ul>
            <Link to="/voices" className="inline-block text-xs font-bold text-brand hover:underline">עיצוב קול מיוחד לדמות</Link>
          </section>
          <section className="card space-y-4" aria-label="הפקת הסיפור" data-guide="story.create">
            <div><span className="label">מוזיקת רקע</span>{story.music ? <div className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5"><Music size={16} className="shrink-0 text-brand" /><button type="button" className="min-w-0 flex-1 truncate py-1 text-start text-sm font-bold text-ink hover:underline" onClick={() => setPicking("music")}>{story.music.name}</button><input type="range" className="w-20 accent-brand" min={0} max={1} step={0.05} value={story.music.volume} aria-label="עוצמת המוזיקה" onChange={(e) => edit((s) => ({ ...s, music: s.music && { ...s.music, volume: Number(e.target.value) } }))} /><button type="button" className="btn-icon !size-8" onClick={() => edit((s) => ({ ...s, music: null }))} aria-label="הסרת המוזיקה" title="הסרה"><X size={15} /></button></div> : <button type="button" className="btn btn-quiet w-full" onClick={() => setPicking("music")}><Music size={16} />בחירת מוזיקה</button>}<p className="mt-1 text-xs text-mute">המוזיקה יורדת לבד כשמישהו מדבר.</p></div>
            <label className="block"><span className="flex justify-between text-sm"><b className="font-medium text-ink">הפוגה בין שורות</b><span className="tabular-nums text-mute">{story.gap.toFixed(2)} שנ׳</span></span><input type="range" className="mt-1.5 w-full accent-brand" min={0} max={2} step={0.05} value={story.gap} aria-label="הפוגה בין שורות" onChange={(e) => edit((s) => ({ ...s, gap: Number(e.target.value) }))} /></label>
            <ForecastCard plan={plan} />
            {making ? <Working progress={progress} onCancel={cancel} label="מפיק את הסיפור" /> : <div className="grid gap-2"><button className="btn btn-primary !min-h-12 !text-base" disabled={busy} onClick={() => void produce("file")}><BookHeart size={18} />הפקת הסיפור</button><button className="btn btn-outline" disabled={busy} onClick={() => void produce("studio")}><AudioLines size={16} />עריכה באולפן, ערוץ לכל דמות</button></div>}
            <p className="text-xs leading-5 text-mute">שורה שכבר הופקה באותו קול ובאותו סגנון אינה מופקת שוב, ולכן תיקון קטן מהיר וזול.</p>
          </section>
          {track && <TrackCard track={track} />}
        </div>}
      </div>
      {picking && <SoundPicker title={picking === "music" ? "מוזיקת רקע" : "הוספת צליל"} only={picking === "music" ? MUSIC : undefined} onPick={pickSound} onClose={() => setPicking(null)} />}
    </>
  );
}
