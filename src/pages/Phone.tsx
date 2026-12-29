import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronLeft, FileText, Folder, FolderPlus, Loader2, LogOut, MoreVertical, Phone as PhoneIcon, PhoneCall, Play, RefreshCw, Trash2, Upload } from "lucide-react";
import { useAppStore } from "../lib/AppStore";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { useAiAction } from "../lib/useAiAction";
import { decodeBlob } from "../lib/studio/engine";
import { checkCode, checkPhone, downloadFromPhone, EXTENSION_TYPES, join, loginPhone, logoutPhone, phone, PhoneError, sendCode, uploadToPhone, usePhone, type MfaMethod, type PhoneCalls, type PhoneFolder } from "../lib/phone";
import AudioPlayer from "../components/AudioPlayer";
import { Empty, Menu, PageHeader, Working, formatTime } from "../components/ui";

const SEND = { SMS: "הודעת SMS", CALL: "שיחה", EMAIL: "מייל" } as const, say = (error: unknown) => (error instanceof Error ? error.message : "הפעולה לא הושלמה");
const typeName = (type: string) => EXTENSION_TYPES.find((t) => t.value === type)?.label ?? type;

function Login() {
  const [number, setNumber] = useState(""), [password, setPassword] = useState(""), [methods, setMethods] = useState<MfaMethod[] | null>(null), [sent, setSent] = useState(""), [code, setCode] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const attempt = async (action: () => Promise<void>) => { setBusy(true); setError(""); try { await action(); } catch (e) { setError(say(e)); if (e instanceof PhoneError && e.code === "expired") setMethods(null); } finally { setBusy(false); } };
  const login = (e: FormEvent) => { e.preventDefault(); void attempt(async () => { setMethods(await loginPhone(number, password)); setPassword(""); }); };
  const verify = (e: FormEvent) => { e.preventDefault(); void attempt(() => checkCode(code)); };
  return (
    <section className="card mx-auto max-w-lg" data-guide="phone.login" data-secret="">
      {!methods ? (
        <form onSubmit={login} className="space-y-4" autoComplete="off">
          <div><label className="label" htmlFor="phone-number">מספר המערכת</label><input id="phone-number" className="field" dir="ltr" inputMode="numeric" required value={number} onChange={(e) => setNumber(e.target.value)} placeholder="0770000000" /></div>
          <div><label className="label" htmlFor="phone-password">סיסמת הניהול</label><input id="phone-password" type="password" className="field" dir="ltr" required autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <button className="btn btn-primary w-full" disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />}התחברות</button>
          <p className="text-xs leading-5 text-mute">הסיסמה נשלחת לימות המשיח פעם אחת ואינה נשמרת. החיבור נשאר פתוח 30 דקות מהפעולה האחרונה, בדפדפן הזה בלבד.</p>
        </form>
      ) : (
        <div className="space-y-4">
          <div><h2 className="font-bold text-ink">אימות דו-שלבי</h2><p className="mt-1 text-sm leading-6 text-mute">ימות המשיח דורשת קוד חד-פעמי. בחרו לאן לשלוח אותו.</p></div>
          {!methods.length && <p className="text-sm text-danger">לא הוגדרה במערכת דרך לקבלת קוד. הגדירו טלפון או מייל לאימות באתר הניהול של ימות המשיח.</p>}
          <ul className="space-y-2">{methods.map((m) => <li key={m.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-3 py-2"><span className="min-w-0 flex-1 text-sm text-ink"><b dir="ltr">{m.label}</b>{m.note && <span className="text-mute"> {m.note}</span>}</span>{m.types.map((t) => <button key={t} className="btn btn-quiet !min-h-9" disabled={busy} onClick={() => void attempt(async () => { await sendCode(m.id, t); setSent(m.label); })}>{SEND[t]}</button>)}</li>)}</ul>
          {sent && <form onSubmit={verify} className="flex items-end gap-2"><div className="flex-1"><label className="label" htmlFor="phone-code">הקוד שנשלח אל <span dir="ltr">{sent}</span></label><input id="phone-code" className="field" dir="ltr" inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={(e) => setCode(e.target.value)} /></div><button className="btn btn-primary" disabled={busy || !code.trim()}>אישור</button></form>}
          <button className="btn btn-quiet" onClick={() => { setMethods(null); setSent(""); void logoutPhone(); }}>חזרה</button>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </section>
  );
}

function Uploader({ folder, initial, onDone }: { folder: string; initial: string | null; onDone: () => void }) {
  const store = useAppStore(), toast = useToast(), job = useAiAction("phone-upload"), [source, setSource] = useState<{ blob: Blob; name: string } | null>(null), [name, setName] = useState(""), [mode, setMode] = useState<"next" | "name">("next"), [replace, setReplace] = useState(false);
  useEffect(() => { const t = store.tracks.find((x) => x.id === initial); if (t) setSource({ blob: t.blob, name: t.title }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [initial, store.storageReady]);
  const clean = name.trim().replace(/\.wav$/i, "");
  const send = () => { if (!source) return; void job.run("upload", (signal) => uploadToPhone(source.blob, mode === "next" ? { path: folder, numbered: true } : { path: join(folder, `${clean}.wav`), numbered: false, replace }, { signal, onProgress: (fraction, message) => job.setProgress({ done: 0, total: 0, fraction, message }) }), (path) => { toast(`הקובץ עלה אל ${path}`, "success"); setSource(null); setName(""); setReplace(false); onDone(); }); };
  return (
    <section className="card space-y-4" data-guide="phone.upload" aria-label="העלאה">
      <div><h2 className="font-bold text-ink">העלאת הקלטה</h2><p className="mt-1 text-sm text-mute">אל {folder === "/" ? "התפריט הראשי" : <>שלוחה <span dir="ltr">{folder}</span></>}. הקובץ מומר לפורמט של הטלפון.</p></div>
      <select className="field" aria-label="הקלטה מהספרייה" value={store.tracks.find((t) => t.blob === source?.blob)?.id ?? ""} onChange={(e) => { const t = store.tracks.find((x) => x.id === e.target.value); setSource(t ? { blob: t.blob, name: t.title } : null); }}><option value="">בחירה מהספרייה</option>{store.tracks.map((t) => <option key={t.id} value={t.id}>{t.title}{t.duration ? ` (${formatTime(t.duration)})` : ""}</option>)}</select>
      <label className="btn btn-quiet w-full cursor-pointer"><Upload size={16} />{source && !store.tracks.some((t) => t.blob === source.blob) ? source.name : "או קובץ מהמחשב"}<input type="file" accept="audio/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) setSource({ blob: f, name: f.name }); e.target.value = ""; }} /></label>
      <div className="segmented w-full" role="group" aria-label="שם הקובץ במערכת"><button className="flex-1" aria-pressed={mode === "next"} onClick={() => setMode("next")}>המספר הבא בתור</button><button className="flex-1" aria-pressed={mode === "name"} onClick={() => setMode("name")}>שם שאבחר</button></div>
      {mode === "name" && <div className="space-y-2"><input className="field" dir="ltr" value={name} onChange={(e) => setName(e.target.value)} placeholder="000 / M1000" aria-label="שם הקובץ" /><p className="text-xs leading-5 text-mute">M1000 הוא קובץ התפריט של שלוחת תפריט. קבצים להשמעה הם לפי מספר, למשל 000.</p><label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" className="size-4 accent-brand" checked={replace} onChange={(e) => setReplace(e.target.checked)} />להחליף קובץ קיים בשם הזה</label></div>}
      {job.loadingKey ? <Working progress={job.progress} onCancel={job.cancel} label="מעלה" /> : <button className="btn btn-primary w-full" disabled={!source || (mode === "name" && !clean)} onClick={send}><Upload size={16} />העלאה</button>}
    </section>
  );
}

function Editor({ path, onClose }: { path: string; onClose: () => void }) {
  const toast = useToast(), [saved, setSaved] = useState<string | null>(null), [text, setText] = useState(""), [original, setOriginal] = useState(""), [busy, setBusy] = useState(false), dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); phone<{ contents: string }>("read", { path }).then(({ contents }) => { setSaved(contents); setText(contents); setOriginal(contents); }, (e) => { toast(say(e)); onClose(); }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [path]);
  const write = async (contents: string) => { setBusy(true); try { await phone("write", { path, contents }); setSaved(contents); setText(contents); toast("ההגדרות נשמרו במערכת", "success"); } catch (e) { toast(say(e)); } finally { setBusy(false); } };
  return (
    <dialog ref={dialog} onClose={onClose} className="w-[min(44rem,calc(100vw-1.5rem))] rounded-xl border border-line bg-surface p-5 text-ink shadow-2xl backdrop:bg-black/50">
      <h2 className="font-bold" dir="ltr">{path}</h2>
      {saved === null ? <div className="py-10 text-center"><Loader2 className="mx-auto animate-spin text-brand" /></div> : <>
        <textarea className="field mt-3 resize-y font-mono !leading-7" rows={14} dir="auto" value={text} onChange={(e) => setText(e.target.value)} aria-label={`תוכן ${path}`} />
        <div className="mt-3 flex flex-wrap gap-2"><button className="btn btn-primary" disabled={busy || text === saved} onClick={() => void write(text)}>שמירה</button>{saved !== original && <button className="btn btn-outline" disabled={busy} onClick={() => void write(original)}>החזרת התוכן הקודם</button>}<button className="btn btn-quiet" onClick={() => { if (text === saved || window.confirm("לסגור בלי לשמור את השינויים?")) dialog.current?.close(); }}>סגירה</button></div>
        <p className="mt-2 text-xs text-mute">השינוי נכנס לתוקף מיד לכל המאזינים. אפשר להחזיר את התוכן הקודם כל עוד החלון פתוח.</p>
      </>}
    </dialog>
  );
}

function Explorer({ track }: { track: string | null }) {
  const { session } = usePhone(), store = useAppStore(), toast = useToast(), [path, setPath] = useState("/"), [folder, setFolder] = useState<PhoneFolder | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(""), [calls, setCalls] = useState<PhoneCalls | null>(null), [playing, setPlaying] = useState<{ path: string; url: string; blob: Blob } | null>(null), [busy, setBusy] = useState(""), [editing, setEditing] = useState(""), [creating, setCreating] = useState(false), [fresh, setFresh] = useState({ number: "", title: "", type: "playfile" });
  const ticket = useRef(0);
  const load = useCallback(async (to: string) => { const mine = ++ticket.current; setLoading(true); setError(""); try { const next = await phone<PhoneFolder>("list", { path: to }); if (mine === ticket.current) setFolder(next); } catch (e) { if (mine === ticket.current) { setFolder(null); setError(say(e)); } } finally { if (mine === ticket.current) setLoading(false); } }, []);
  useEffect(() => { void load(path); }, [load, path]);
  useEffect(() => () => { if (playing) URL.revokeObjectURL(playing.url); }, [playing]);
  const act = async (key: string, action: () => Promise<unknown>, message = "", reload = true) => { setBusy(key); try { await action(); if (message) toast(message, "success"); if (reload) await load(path); } catch (e) { toast(say(e)); } finally { setBusy(""); } };
  const play = (name: string) => void act(name, async () => { const blob = await downloadFromPhone(join(path, name)); setPlaying({ path: join(path, name), url: URL.createObjectURL(blob), blob }); }, "", false);
  const keep = (name: string) => void act(name, async () => { const blob = await downloadFromPhone(join(path, name)), { duration } = await decodeBlob(blob); await store.addTrack({ blob, duration, title: `${session?.number ?? "טלפון"} ${join(path, name)}`, voice: "מערכת טלפונית", style: "", kind: "audio", quiet: true }); }, "הקובץ נשמר בספרייה", false);
  const place = (name: string, isFolder: boolean, action: "move" | "copy") => {
    const from = join(path, name), target = window.prompt(action === "move" ? `לאן להעביר את ${from}? אפשר גם לשנות כאן את השם.` : `לאן להעתיק את ${from}?`, from)?.trim();
    if (target && target !== from) void act(name, () => phone(action, { what: from, target, folder: isFolder }), action === "move" ? "ההעברה הושלמה" : "ההעתקה הושלמה");
  };
  const remove = (name: string, isFolder: boolean) => { if (window.confirm(isFolder ? `למחוק את שלוחה ${join(path, name)} עם כל מה שבתוכה? אי אפשר לשחזר.` : `למחוק את ${join(path, name)} מהמערכת הטלפונית? אי אפשר לשחזר.`)) void act(name, () => phone("delete", { what: join(path, name), folder: isFolder }), "נמחק"); };
  const create = (e: FormEvent) => { e.preventDefault(); void act("create", async () => { await phone("folder", { path: join(path, fresh.number.trim()), title: fresh.title, type: fresh.type, create: true }); setCreating(false); setFresh({ number: "", title: "", type: "playfile" }); }, "השלוחה נוצרה"); };
  const parts = path === "/" ? [] : path.split("/"), menu = (name: string, isFolder: boolean) => (
    <Menu align="end" button={(p) => <button className="btn-icon !size-8" {...p} disabled={!!busy} aria-label={`פעולות על ${name}`}>{busy === name ? <Loader2 size={16} className="animate-spin" /> : <MoreVertical size={16} />}</button>}>
      {isFolder && <button className="menu-item" onClick={() => { const title = window.prompt("השם של השלוחה", folder?.folders.find((f) => f.name === name)?.title ?? ""); if (title !== null) void act(name, () => phone("folder", { path: join(path, name), title }), "השם עודכן"); }}>שינוי הכינוי</button>}
      {!isFolder && <button className="menu-item" onClick={() => keep(name)}>שמירה בספרייה</button>}
      <button className="menu-item" onClick={() => place(name, isFolder, "move")}>העברה או שינוי שם</button>
      <button className="menu-item" onClick={() => place(name, isFolder, "copy")}>העתקה</button>
      <button className="menu-item !text-danger" onClick={() => remove(name, isFolder)}><Trash2 size={15} />מחיקה</button>
    </Menu>
  );
  return (
    <div className="space-y-5">
      <section className="card flex flex-wrap items-center gap-x-6 gap-y-3" aria-label="פרטי המערכת">
        <span className="min-w-0 flex-1"><b className="block truncate text-ink">{session?.name || "המערכת שלי"}</b><span className="text-sm tabular-nums text-mute" dir="ltr">{session?.number}</span></span>
        <span className="text-sm text-mute">יחידות<b className="block tabular-nums text-ink">{session?.units.toLocaleString("he-IL")}</b></span>
        {calls && <span className="text-sm text-mute">שיחות עכשיו<b className="block tabular-nums text-ink">{calls.count}</b></span>}
        <button className="btn btn-quiet" disabled={busy === "calls"} onClick={() => void act("calls", async () => setCalls(await phone<PhoneCalls>("calls")), "", false)}><PhoneCall size={16} />{calls ? "רענון השיחות" : "שיחות פעילות"}</button>
        <button className="btn btn-quiet" onClick={() => void logoutPhone()}><LogOut size={16} />ניתוק</button>
        {calls && calls.calls.length > 0 && <ul className="w-full divide-y divide-line text-sm">{calls.calls.map((c, i) => <li key={i} className="flex justify-between gap-3 py-1.5"><span dir="ltr">{c.from || "חסוי"}</span><span className="text-mute">שלוחה <span dir="ltr">{c.path || "/"}</span></span><span className="tabular-nums">{formatTime(c.duration)}</span></li>)}</ul>}
      </section>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="card" aria-label="השלוחות והקבצים">
          <div className="mb-3 flex flex-wrap items-center gap-1">
            <nav className="flex min-w-0 flex-1 flex-wrap items-center text-sm font-bold" aria-label="מיקום"><button className="rounded px-1.5 py-1 text-brand hover:bg-soft" onClick={() => setPath("/")}>ראשי</button>{parts.map((p, i) => <span key={i} className="flex items-center"><ChevronLeft size={14} className="text-mute" /><button className="rounded px-1.5 py-1 text-brand hover:bg-soft" onClick={() => setPath(parts.slice(0, i + 1).join("/"))}>{p}</button></span>)}</nav>
            <button className="btn-icon" onClick={() => setCreating((c) => !c)} aria-pressed={creating} title="שלוחה חדשה" aria-label="שלוחה חדשה"><FolderPlus size={17} /></button><button className="btn-icon" onClick={() => void load(path)} title="רענון" aria-label="רענון"><RefreshCw size={16} className={loading ? "animate-spin" : ""} /></button>
          </div>
          {folder && (folder.title || folder.type) && <p className="mb-3 text-sm text-mute">{[folder.title, typeName(folder.type)].filter(Boolean).join(" · ")}</p>}
          {creating && <form onSubmit={create} className="mb-4 grid gap-2 rounded-lg bg-soft p-3 sm:grid-cols-[6rem_1fr_9rem_auto]"><input required className="field" dir="ltr" inputMode="numeric" pattern="\d{1,9}" placeholder="מספר" aria-label="מספר השלוחה" value={fresh.number} onChange={(e) => setFresh({ ...fresh, number: e.target.value })} /><input className="field" placeholder="כינוי" aria-label="כינוי השלוחה" value={fresh.title} onChange={(e) => setFresh({ ...fresh, title: e.target.value })} /><select className="field" aria-label="סוג השלוחה" value={fresh.type} onChange={(e) => setFresh({ ...fresh, type: e.target.value })}>{EXTENSION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select><button className="btn btn-primary" disabled={busy === "create"}>יצירה</button></form>}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          {folder && <ul className="divide-y divide-line">
            {folder.folders.map((f) => <li key={`d${f.name}`} className="flex items-center gap-1 py-1"><button className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-2 text-start hover:bg-soft" onClick={() => setPath(join(path, f.name))}><Folder size={18} className="shrink-0 text-brand" /><b className="tabular-nums text-ink">{f.name}</b><span className="truncate text-sm text-mute">{[f.title, typeName(f.type)].filter(Boolean).join(" · ")}</span></button>{menu(f.name, true)}</li>)}
            {folder.files.map((f) => <li key={`f${f.name}`} className="py-1"><div className="flex items-center gap-1"><button className="btn-icon !size-9 text-brand" onClick={() => play(f.name)} disabled={!!busy} aria-label={`השמעת ${f.name}`} title="השמעה">{busy === f.name ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} className="-scale-x-100" />}</button><span className="min-w-0 flex-1"><b className="text-sm text-ink" dir="ltr">{f.name}</b><span className="ms-2 text-xs text-mute">{[f.title, f.duration, f.date].filter(Boolean).join(" · ")}</span></span>{menu(f.name, false)}</div>{playing?.path === join(path, f.name) && <div className="py-2"><AudioPlayer key={playing.url} id={playing.url} src={playing.url} blob={playing.blob} title={f.name} compact /></div>}</li>)}
            {folder.configs.map((f) => <li key={`c${f.name}`} className="py-1"><button className="flex w-full items-center gap-3 rounded-lg p-2 text-start hover:bg-soft" onClick={() => setEditing(join(path, f.name))}><FileText size={17} className="shrink-0 text-mute" /><b className="text-sm text-ink" dir="ltr">{f.name}</b><span className="text-xs text-mute">עריכה</span></button></li>)}
          </ul>}
          {folder && !folder.folders.length && !folder.files.length && !folder.configs.length && <Empty icon={Folder} title="השלוחה ריקה" text="אפשר להעלות אליה הקלטה או ליצור בה שלוחה." />}
          {folder && folder.files.length >= 200 && <p className="mt-2 text-xs text-mute">מוצגים 200 הקבצים הראשונים.</p>}
        </section>
        <Uploader folder={path} initial={track} onDone={() => void load(path)} />
      </div>
      {editing && <Editor path={editing} onClose={() => { setEditing(""); void load(path); }} />}
    </div>
  );
}

export default function Phone() {
  const { session, checked } = usePhone(), { user, loading } = useAuth(), [params] = useSearchParams(), [error, setError] = useState("");
  useEffect(() => { if (user) checkPhone().then(() => setError(""), (e) => setError(say(e))); }, [user]);
  return (
    <>
      <PageHeader title="מערכת טלפונית" text="העלאת הקלטות וניהול השלוחות במערכת של ימות המשיח." />
      {!loading && !user ? <Empty icon={PhoneIcon} title="נדרש חשבון באתר" text="ההתחברות לאתר מגינה על החיבור למערכת הטלפונית שלכם." action={<Link className="btn btn-primary" to="/login" state={{ from: "/phone" }}>התחברות או הרשמה</Link>} />
        : loading || !checked ? <div className="py-20 text-center"><Loader2 className="mx-auto animate-spin text-brand" /></div>
        : session ? <Explorer track={params.get("track")} /> : <>{error && <p role="alert" className="mx-auto mb-3 max-w-lg text-sm text-danger">{error}</p>}<Login /></>}
    </>
  );
}
