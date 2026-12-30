import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Check, Loader2, Mic, Pencil, Sparkles, Trash2, Wand2 } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { errorMessage, useAiAction } from "../lib/useAiAction";
import { deleteVoice, DESIGN_MODELS, designVoice, keepVoice, renameVoice, usableVoices, useDesignedVoices, type DesignedVoice, type VoiceDraft } from "../lib/designedVoices";
import { geminiTextCall, getSelectedTtsModel, isModernTts } from "../lib/gemini";
import { permit } from "../lib/permit";
import { narrate } from "../lib/speech";
import { prompts } from "../lib/prompts";
import AudioPlayer from "../components/AudioPlayer";
import { Empty, PageHeader } from "../components/ui";

const TRAITS: Array<{ title: string; options: string[] }> = [
  { title: "גיל", options: ["ילד", "צעיר", "בוגר", "מבוגר", "קשיש"] },
  { title: "גוון", options: ["עמוק", "בהיר", "חם", "צרוד מעט", "קטיפתי", "חד וברור"] },
  { title: "אופי", options: ["סמכותי", "ידידותי", "רגוע", "נמרץ", "חכם ומיושב", "שובב"] },
  { title: "דיבור", options: ["איטי ומדוד", "קצב טבעי", "מהיר", "הגייה מדויקת", "נימה אירונית קלה"] },
];
const SAMPLE = "שלום וברוכים הבאים. כך נשמע הקול החדש, במשפט רגיל ובשאלה: האם הוא מתאים לכם?";

export default function Voices() {
  const store = useAppStore(), { canCreate } = useAuth(), { apiOpts } = store, navigate = useNavigate(), toast = useToast(), { loadingKey, run, cancel } = useAiAction("voices");
  const all = useDesignedVoices(), usable = new Set(usableVoices(apiOpts).map((v) => v.id)), modern = isModernTts(getSelectedTtsModel());
  const [idea, setIdea] = useState(""), [picked, setPicked] = useState<string[]>([]), [prompt, setPrompt] = useState(""), [name, setName] = useState(""), [gender, setGender] = useState<DesignedVoice["gender"]>("male"), [model, setModel] = useState(DESIGN_MODELS[0]);
  const [draft, setDraft] = useState<(VoiceDraft & { url: string }) | null>(null), [heard, setHeard] = useState<Record<string, { url: string; blob: Blob }>>({}), urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const url = (blob: Blob) => { const u = URL.createObjectURL(blob); urls.current.push(u); return u; }, busy = loadingKey !== null;
  const ready = () => { if (!canCreate) { navigate("/login", { state: { from: "/voices" } }); return false; } if (!apiOpts.currentApiKey) { toast("כדי לעצב קול יש להוסיף מפתח Gemini"); navigate("/settings/keys"); return false; } return true; };
  const write = () => { if (!idea.trim() && !picked.length) return toast("כתבו רעיון או בחרו תכונות"); if (ready()) void run("write", (signal) => geminiTextCall(prompts.voiceDesign(idea.trim(), picked, gender), { ...apiOpts, signal }), (t) => setPrompt(t.trim())); };
  const discard = async (d: VoiceDraft | null) => { setDraft(null); if (d) await deleteVoice(d, apiOpts).catch(() => undefined); };
  const create = () => {
    if (prompt.trim().length < 10) return toast("תארו את הקול, או השתמשו בניסוח בעזרת AI");
    if (ready()) void run("design", async (signal) => { await permit("narration"); return designVoice({ name, prompt, gender, model }, { ...apiOpts, signal }); }, (d) => { const old = draft; setDraft({ ...d, url: d.sample.size ? url(d.sample) : "" }); if (old) void deleteVoice(old, apiOpts).catch(() => undefined); });
  };
  const keep = () => { if (!draft) return; if (!name.trim()) return toast("תנו שם לקול"); const v = keepVoice(draft, { name, prompt, gender }); setDraft(null); setName(""); toast(`הקול "${v.name}" נשמר ומופיע בבחירת הקולות`, "success"); };
  const listen = (v: DesignedVoice) => void run(`listen-${v.id}`, (signal) => narrate(SAMPLE, "", v.id, { ...apiOpts, signal }), (r) => setHeard((h) => ({ ...h, [v.id]: { url: url(r.blob), blob: r.blob } })));
  const use = (v: DesignedVoice) => { store.setVoice(v.id); navigate("/narration"); };
  const remove = async (v: DesignedVoice) => { if (!window.confirm(`למחוק את הקול "${v.name}"? הוא יימחק גם אצל Google, והקלטות קיימות יישארו.`)) return; try { await deleteVoice(v, apiOpts); } catch (error) { toast(errorMessage(error)); } };
  return (
    <>
      <PageHeader title="עיצוב קולות" text="מתארים קול במילים, Gemini יוצר אותו, והוא מצטרף לרשימת הקולות בקריינות, בפודקאסט ובסיפורים." />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="card space-y-5" aria-label="עיצוב קול חדש" data-guide="voices.design">
          <div>
            <label className="label" htmlFor="idea">הרעיון שלכם</label>
            <input id="idea" className="field" value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="למשל: מגיד שיעור ותיק שמסביר בסבלנות" />
            <div className="mt-3 space-y-2">{TRAITS.map((t) => <div key={t.title} className="flex flex-wrap items-center gap-1.5"><span className="w-12 text-xs font-bold text-mute">{t.title}</span>{t.options.map((o) => <button key={o} type="button" aria-pressed={picked.includes(o)} onClick={() => setPicked((p) => (p.includes(o) ? p.filter((x) => x !== o) : [...p, o]))} className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${picked.includes(o) ? "bg-brand text-onbrand" : "bg-soft text-ink hover:bg-line"}`}>{o}</button>)}</div>)}</div>
            <div className="mt-3 flex flex-wrap items-center gap-3"><div className="segmented" role="group" aria-label="סוג הקול">{([["male", "גברי"], ["female", "נשי"], ["neutral", "ללא העדפה"]] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={gender === v} onClick={() => setGender(v)}>{l}</button>)}</div>
              <button type="button" className="btn btn-quiet" disabled={busy} onClick={write}>{loadingKey === "write" ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}ניסוח בעזרת AI</button></div>
          </div>
          <div className="border-t border-line pt-5">
            <label className="label" htmlFor="voice-prompt">תיאור הקול</label>
            <textarea id="voice-prompt" className="field resize-y !leading-7" rows={5} maxLength={2000} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="גיל, גוון, אופי, קצב ומבטא. אפשר לערוך את הניסוח לפני היצירה." />
            <p className="mt-1.5 text-xs leading-5 text-mute">כאן קובעים מי מדבר. איך הוא אומר משפט מסוים קובעים בקריינות, בסגנון ובהנחיות בסוגריים.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2"><label className="block"><span className="label">שם הקול</span><input className="field" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="למשל: המגיד" /></label>
            <label className="block"><span className="label">מודל</span><select className="field" value={model} onChange={(e) => setModel(e.target.value)}><option value={DESIGN_MODELS[0]}>איכות מלאה</option><option value={DESIGN_MODELS[1]}>Lite, מהיר וזול יותר</option></select></label></div>
          {loadingKey === "design" ? <div className="flex items-center gap-3 rounded-lg border border-line bg-soft p-3" role="status"><Loader2 size={18} className="animate-spin text-brand" /><span className="flex-1 text-sm text-ink">Gemini יוצר את הקול</span><button className="btn btn-quiet !min-h-9" onClick={cancel}>ביטול</button></div>
            : <button className={`btn w-full !min-h-12 !text-base ${draft ? "btn-quiet" : "btn-primary"}`} disabled={busy} onClick={create}><Wand2 size={18} />{draft ? "ניסיון נוסף" : "יצירת הקול"}</button>}
          {draft && <div className="space-y-3 rounded-xl border border-brand p-4" data-testid="voice-draft"><b className="text-ink">כך הוא נשמע</b>{draft.url ? <AudioPlayer id={draft.id} src={draft.url} blob={draft.sample} title="דוגמת הקול" /> : <p className="text-sm text-mute">Google לא צירפה דוגמה. אפשר לשמור ולהשמיע מהרשימה.</p>}<div className="flex gap-2"><button className="btn btn-primary" onClick={keep}><Check size={16} />שמירה</button><button className="btn btn-quiet" onClick={() => void discard(draft)}>מחיקה</button></div></div>}
          <details className="text-sm leading-6 text-mute"><summary className="cursor-pointer font-bold text-ink">מחיר ומגבלות</summary><ul className="mt-2 list-disc space-y-1 ps-5"><li>הקראה במודלי Gemini 3.8 כלולה במכסה החינמית של Google, ומעבר לה היא בתשלום לפי המחירון שלה.</li><li>Google אינה מפרסמת אם יצירת הקול עצמה כלולה במכסה החינמית. אם המפתח אינו מורשה, תוצג כאן הודעה ולא יחויב דבר דרך האתר.</li><li>אפשר לשמור עד 200 קולות בכל פרויקט של Google. קול שלא השתמשו בו שנה נמחק.</li><li>הקול שייך למפתח שיצר אותו, ופועל רק איתו.</li></ul><a className="mt-2 inline-block font-bold text-brand underline" href="https://aistudio.google.com/docs/voice-design" target="_blank" rel="noopener noreferrer">התיעוד של Google</a></details>
        </section>
        <section aria-label="הקולות שלי">
          <h2 className="mb-3 font-bold text-ink">הקולות שלי</h2>
          {!modern && all.length > 0 && <p className="mb-3 rounded-lg border border-sun px-3 py-2 text-sm leading-6 text-ink">קולות אישיים פועלים במודלי Gemini 3.8. <Link to="/settings/models" className="font-bold text-brand underline">החלפת מודל</Link></p>}
          <div className="space-y-3">{all.length ? all.map((v) => (
            <article key={v.id} className="glass rounded-xl p-3.5" data-testid="designed-voice">
              <h3 className="font-bold text-ink">{v.name}</h3><p className="mt-1 line-clamp-3 text-xs leading-5 text-mute" title={v.prompt}>{v.prompt}</p>
              {!usable.has(v.id) && <p className="mt-2 text-xs text-danger">המפתח שיצר את הקול אינו שמור כאן, ולכן אי אפשר להשתמש בו.</p>}
              {heard[v.id] && <div className="mt-3"><AudioPlayer id={`voice-${v.id}`} src={heard[v.id].url} blob={heard[v.id].blob} title={v.name} compact /></div>}
              <div className="mt-3 flex items-center gap-1"><button className="btn btn-quiet !min-h-9 !px-3" disabled={!usable.has(v.id)} onClick={() => use(v)}><Mic size={15} />שימוש בקריינות</button><button className="btn btn-quiet !min-h-9 !px-3" disabled={busy || !usable.has(v.id)} onClick={() => listen(v)}>{loadingKey === `listen-${v.id}` ? <Loader2 size={15} className="animate-spin" /> : null}דוגמה</button><span className="flex-1" />
                <button className="btn-icon" title="שינוי שם" aria-label={`שינוי השם של ${v.name}`} onClick={() => { const next = window.prompt("שם הקול", v.name); if (next) renameVoice(v.id, next); }}><Pencil size={15} /></button><button className="btn-icon hover:!text-danger" title="מחיקה" aria-label={`מחיקת ${v.name}`} onClick={() => void remove(v)}><Trash2 size={16} /></button></div>
            </article>
          )) : <Empty icon={Wand2} title="עדיין אין קולות אישיים" text="הקולות שתשמרו יופיעו כאן ובכל בחירת קול של Gemini." />}</div>
        </section>
      </div>
    </>
  );
}
