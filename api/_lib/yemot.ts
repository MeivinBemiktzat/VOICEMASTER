/**
 * חיבור ל-API של ימות המשיח. הסיסמה אינה נשמרת: רק אסימון ההתחברות, מוצפן בעוגייה שהדפדפן לא יכול לקרוא.
 * תיעוד: https://f2.freeivr.co.il/topic/55 , ואימות דו-שלבי: https://f2.freeivr.co.il/post/159985
 */
const BASE = "https://www.call2all.co.il/ym/api/";
export class YemotError extends Error { constructor(readonly code: "login" | "expired" | "mfa" | "denied" | "failed" | "network" | "input", message: string) { super(message); } }
type Fetcher = typeof fetch;

/** נתיב של שלוחה: ספרות בלבד, ותיקיות מערכת מוכרות. מונע יציאה מהמערכת והזרקת פרמטרים. */
export function folderPath(input: unknown): string {
  const path = String(input ?? "/").trim().replace(/^ivr2:/, "").replace(/^\/+|\/+$/g, "");
  if (!path) return "/";
  if (path.length > 200 || !path.split("/").every((part) => /^[\w\u05D0-\u05EA][\w\u05D0-\u05EA .-]{0,60}$/.test(part) && !/^\.+$/.test(part))) throw new YemotError("input", "הנתיב אינו תקין.");
  return path;
}
export function filePath(input: unknown): string {
  const path = folderPath(input);
  if (path === "/" || !/\.[a-z0-9]{2,5}$/i.test(path)) throw new YemotError("input", "שם הקובץ אינו תקין.");
  return path;
}
const TEXT = /\.(ini|tts|txt|csv|ymgr|lst)$/i;
export const textPath = (input: unknown) => { const path = filePath(input); if (!TEXT.test(path)) throw new YemotError("input", "אפשר לערוך רק קובצי טקסט והגדרות."); return path; };
const ivr = (path: string) => `ivr2:${path === "/" ? "/" : path}`;

function readError(data: any, status: number): YemotError {
  const message = String(data?.message || `HTTP ${status}`);
  if (/MFA_REQUIRED/i.test(message)) return new YemotError("mfa", "נדרש אימות דו-שלבי.");
  if (/password is incorrect|user ?name|login/i.test(message)) return new YemotError("login", "מספר המערכת או הסיסמה שגויים.");
  if (/token|session|not logged/i.test(message)) return new YemotError("expired", "ההתחברות למערכת הטלפונית פגה. התחברו שוב.");
  const wait = message.match(/wait (\d+)s/i);
  if (wait) return new YemotError("denied", `יש להמתין ${wait[1]} שניות לפני שליחת קוד נוסף.`);
  if (data?.responseStatus === "FORBIDDEN") return new YemotError("denied", "המערכת הטלפונית לא אישרה את הפעולה.");
  return new YemotError("failed", /[\u05D0-\u05EA]/.test(message) ? message.slice(0, 200) : "המערכת הטלפונית לא השלימה את הפעולה.");
}
async function parse(response: Response) {
  const data = (await response.json().catch(() => null)) as any;
  if (!data) throw new YemotError("network", "המערכת הטלפונית החזירה תשובה לא מובנת. נסו שוב בעוד רגע.");
  if (data.responseStatus !== "OK") throw readError(data, response.status);
  return data;
}
/** תמיד POST: האסימון והסיסמה אינם מופיעים בכתובת. */
export async function yemot(command: string, params: Record<string, unknown>, fetcher: Fetcher = fetch): Promise<any> {
  let response: Response;
  try { response = await fetcher(BASE + command, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params), signal: AbortSignal.timeout(25_000) }); }
  catch { throw new YemotError("network", "לא ניתן להתחבר לימות המשיח כרגע. נסו שוב בעוד רגע."); }
  return parse(response);
}

const text = (value: unknown, max = 200) => String(value ?? "").slice(0, max);
/** רק מה שהמסך צריך. התשובה המקורית כוללת סיסמאות, כתובת מייל וטלפון. */
export const publicSession = (d: any) => ({ number: text(d.username, 30), name: text(d.name || d.organization || d.contactName), units: Number(d.units) || 0, unitsExpire: text(d.unitsExpireDate, 40) });
export const publicMfa = (d: any) => (Array.isArray(d.mfaMethods) ? d.mfaMethods : []).filter((m: any) => m.STATUS === "ACTIVE" && Array.isArray(m.SEND_TYPE) && m.SEND_TYPE.length).map((m: any) => ({ id: Number(m.ID), label: text(m.VALUE, 60), note: text(m.NOTE, 60), types: m.SEND_TYPE.filter((t: any) => ["CALL", "SMS", "EMAIL"].includes(t)) }));
export function publicDir(d: any) {
  const ini = d.extIni && typeof d.extIni === "object" ? d.extIni : {};
  return {
    path: text(d.thisPath, 300).replace(/^ivr2:/, ""), title: text(ini.title), type: text(ini.type, 60),
    folders: (d.dirs || []).map((x: any) => ({ name: text(x.name, 80), type: text(x.extType, 60), title: text(x.extTitle) })),
    files: (d.files || []).map((x: any) => ({ name: text(x.name, 120), kind: "audio", size: Number(x.size) || 0, duration: text(x.durationStr, 12), date: text(x.mtime || x.date, 40), title: text(x.meta?.title || x.title || "") })),
    configs: [...(d.ini || []), ...(d.html || [])].map((x: any) => ({ name: text(x.name, 120), size: Number(x.size) || 0, date: text(x.mtime, 40) })),
    messages: (d.messages || []).map((x: any) => ({ name: text(x.name, 120), exists: x.exists !== false, label: text(x.label || x.description || "") })).filter((x: any) => x.exists),
  };
}

const EXTENSION_TYPES = new Set(["menu", "playfile", "record", "voice_mail"]);
/** כל הפעולות המותרות. פעולה שאינה ברשימה אינה עוברת הלאה. */
export async function act(token: string, action: string, b: any, fetcher: Fetcher = fetch): Promise<any> {
  const run = (command: string, params: Record<string, unknown> = {}) => yemot(command, { token, ...params }, fetcher);
  switch (action) {
    case "status": return publicSession(await run("GetSession"));
    case "list": { const from = Math.max(0, Math.floor(Number(b.from) || 0)); return publicDir(await run("GetIVR2Dir", { path: folderPath(b.path), filesFrom: from, filesLimit: from + 200, orderBy: ["name", "mtime", "size"].includes(b.orderBy) ? b.orderBy : "name", orderDir: b.orderDir === "desc" ? "desc" : "asc" })); }
    case "calls": { const d = await run("GetIncomingCalls"); return { count: Number(d.callsCount) || 0, calls: (d.calls || []).slice(0, 100).map((c: any) => ({ from: text(c.callerIdNum, 60), duration: Number(c.duration) || 0, path: text(c.path, 120) })) }; }
    case "copy": case "move": {
      const from = b.folder ? folderPath(b.what) : filePath(b.what), target = b.folder ? folderPath(b.target) : filePath(b.target);
      if (from === "/" || from === target || (b.folder && `${target}/`.startsWith(`${from}/`))) throw new YemotError("input", "היעד אינו תקין.");
      if (!b.folder) await absent(run, target);
      return check(await run("FileAction", { action, what: ivr(from), target: ivr(target) }));
    }
    case "delete": { const path = b.folder ? folderPath(b.what) : filePath(b.what); if (path === "/") throw new YemotError("input", "אי אפשר למחוק את התפריט הראשי."); return check(await run("FileAction", { action: "delete", what: ivr(path) })); }
    case "folder": {
      const path = folderPath(b.path), title = text(b.title, 100).replace(/[\r\n=]/g, " ").trim(), type = String(b.type || "");
      if (path === "/" || !/(^|\/)\d{1,9}$/.test(path)) throw new YemotError("input", "מספר השלוחה צריך להיות ספרות בלבד.");
      if (type && !EXTENSION_TYPES.has(type)) throw new YemotError("input", "סוג השלוחה אינו נתמך כאן.");
      if (b.create && await exists(run, `${path}/ext.ini`)) throw new YemotError("input", "כבר קיימת שלוחה במספר הזה.");
      await run("UpdateExtension", { path: ivr(path), ...(type ? { type } : {}), title });
      return { ok: true };
    }
    case "read": { const d = await run("GetTextFile", { what: ivr(textPath(b.path)) }); return { contents: String(d.contents ?? "").slice(0, 500_000) }; }
    case "write": {
      const path = textPath(b.path), contents = String(b.contents ?? "");
      if (contents.length > 200_000) throw new YemotError("input", "הקובץ ארוך מדי.");
      if (b.create) await absent(run, path);
      await run("UploadTextFile", { what: ivr(path), contents });
      return { ok: true };
    }
    default: throw new YemotError("input", "הפעולה אינה מוכרת.");
  }
}
type Run = (command: string, params?: Record<string, unknown>) => Promise<any>;
const check = (d: any) => { if (d.success === false) throw new YemotError("failed", "המערכת הטלפונית לא השלימה את הפעולה."); return { ok: true }; };
const exists = async (run: Run, path: string) => { try { const d = await run("CheckIfFileExists", { path: ivr(path) }); return d.fileExists === true || d.exists === true; } catch (error) { if (error instanceof YemotError && ["failed", "input"].includes(error.code)) return false; throw error; } };
/** לא דורסים קובץ קיים בלי שהמשתמש ביקש זאת במפורש. */
async function absent(run: Run, path: string) { if (await exists(run, path)) throw new YemotError("input", `כבר קיים קובץ בשם ${path.split("/").pop()}. בחרו שם אחר.`); }

export interface UploadPart { id: string; index: number; offset: number; total: number; size: number; name: string; path: string; numbered: boolean; replace: boolean }
export function readUpload(q: any): UploadPart {
  const n = (v: unknown, max: number) => { const x = Number(v); if (!Number.isInteger(x) || x < 0 || x > max) throw new YemotError("input", "נתוני ההעלאה אינם תקינים."); return x; }, id = String(q.id || ""), numbered = q.numbered === "1";
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new YemotError("input", "נתוני ההעלאה אינם תקינים.");
  const path = numbered ? folderPath(q.path) : filePath(q.path);
  if (!numbered && !/\.wav$/i.test(path)) throw new YemotError("input", "שם הקובץ במערכת הטלפונית צריך להסתיים ב-wav.");
  return { id, index: n(q.index, 500), offset: n(q.offset, 5e8), total: n(q.total, 500), size: n(q.size, 5e8), name: text(q.name || "audio.wav", 80).replace(/[^\w.\u05D0-\u05EA -]/g, "_"), path, numbered, replace: q.replace === "1" };
}
/** קובץ גדול נשלח בחלקים, כי בקשה אחת לשרת מוגבלת ל-4.5MB. */
export async function upload(token: string, part: UploadPart, bytes: Uint8Array, fetcher: Fetcher = fetch): Promise<{ done: boolean; path?: string }> {
  const run: Run = (command, params = {}) => yemot(command, { token, ...params }, fetcher);
  if (part.index === 0 && !part.numbered && !part.replace) await absent(run, part.path);
  const common = { token, path: ivr(part.path), convertAudio: "1", autoNumbering: String(part.numbered), qquuid: part.id, qqfilename: part.name, qqtotalfilesize: String(part.size), qqtotalparts: String(part.total), uploader: "yemot-admin" };
  const post = async (url: string, fields: Record<string, string>, file?: Uint8Array) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    if (file) form.append("qqfile", new Blob([file as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), part.name);
    let response: Response;
    try { response = await fetcher(BASE + url, { method: "POST", body: form, signal: AbortSignal.timeout(50_000) }); } catch { throw new YemotError("network", "ההעלאה נקטעה. נסו שוב."); }
    const data = (await response.json().catch(() => null)) as any;
    if (!data || (data.responseStatus !== "OK" && data.success !== true)) throw readError(data, response.status);
    return data;
  };
  if (part.total === 1) { const { token: t, path, convertAudio, autoNumbering } = common, d = await post("UploadFile", { token: t, path, convertAudio, autoNumbering }, bytes); return { done: true, path: text(d.path, 300).replace(/^ivr2:/, "") }; }
  await post("UploadFile", { ...common, qqpartindex: String(part.index), qqpartbyteoffset: String(part.offset), qqchunksize: String(bytes.length) }, bytes);
  if (part.index < part.total - 1) return { done: false };
  const d = await post("UploadFile?done", common);
  return { done: true, path: text(d.path, 300).replace(/^ivr2:/, "") };
}
export async function download(token: string, path: string, fetcher: Fetcher = fetch): Promise<Response> {
  let response: Response;
  try { response = await fetcher(`${BASE}DownloadFile`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, path: ivr(path) }), signal: AbortSignal.timeout(50_000) }); } catch { throw new YemotError("network", "לא ניתן להוריד את הקובץ כרגע."); }
  if (!response.ok || /json/.test(response.headers.get("content-type") || "")) throw readError(await response.json().catch(() => null), response.status);
  return response;
}
