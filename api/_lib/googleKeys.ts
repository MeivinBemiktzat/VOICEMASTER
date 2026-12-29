/**
 * הנפקת מפתח Gemini בחשבון Google של המשתמש: פרויקט, הפעלת Gemini API, חשבון שירות, ומפתח שמוגבל ל-Gemini בלבד.
 * Google דוחה מפתחות לא מוגבלים, ולכן המפתח קשור לחשבון שירות.
 * כל קריאה מבצעת שלב קצר אחד ומחזירה את המצב הבא, כדי לא לחרוג מזמן הריצה של הפונקציה.
 */
export interface KeyState { step: "project" | "project-wait" | "enable" | "enable-wait" | "account" | "key" | "key-wait"; project?: string; operation?: string; tries?: number }
export interface ProjectChoice { id: string; name: string; /** פרויקט שנוצר ב-AI Studio, ובו Gemini API כבר פעיל */ gemini: boolean }
export type KeyResult = { state: KeyState; label: string; waitMs: number } | { key: string; project: string } | { choose: ProjectChoice[]; reason: "quota" | "denied" };
/** api ו-link מופיעים כשצריך להפעיל שירות של Google באופן ידני. */
export class ProvisionError extends Error { constructor(readonly code: string, message: string, readonly api?: string, readonly link?: string) { super(message); } }

const SERVICES = ["generativelanguage.googleapis.com", "apikeys.googleapis.com", "iam.googleapis.com"], ACCOUNT = "voicemaster-gemini", DISPLAY = "VoiceMaster";
const PROJECT = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/, OPERATION = /^operations\/[A-Za-z0-9._-]{1,200}$/, MAX_TRIES = 40;
const LABELS: Record<KeyState["step"], string> = { project: "בודק את חשבון Google", "project-wait": "יוצר פרויקט", enable: "מפעיל את Gemini API", "enable-wait": "מפעיל את Gemini API", account: "מכין את המפתח", key: "מנפיק מפתח", "key-wait": "מנפיק מפתח" };

/** מה שהגיע מהדפדפן נכנס לכתובת של Google, ולכן נבדק תו אחר תו. */
export function readState(input: any): KeyState {
  const step = input?.step ?? "project";
  if (!Object.hasOwn(LABELS, step)) throw new ProvisionError("bad_state", "Unknown step");
  if (step !== "project" && !(typeof input.project === "string" && PROJECT.test(input.project))) throw new ProvisionError("bad_state", "Invalid project");
  if (String(step).endsWith("-wait") && !(typeof input.operation === "string" && OPERATION.test(input.operation))) throw new ProvisionError("bad_state", "Invalid operation");
  return { step, project: input?.project, operation: input?.operation, tries: Math.max(0, Math.floor(Number(input?.tries) || 0)) };
}

const API_NAMES: Array<[RegExp, string, string]> = [
  [/resource ?manager/i, "Cloud Resource Manager API", "cloudresourcemanager.googleapis.com"], [/service ?usage/i, "Service Usage API", "serviceusage.googleapis.com"],
  [/api ?keys/i, "API Keys API", "apikeys.googleapis.com"], [/generative ?language|gemini/i, "Gemini API", "generativelanguage.googleapis.com"], [/\biam\b|identity and access/i, "IAM API", "iam.googleapis.com"],
];
/** מספר הפרויקט של האתר הוא התחילית של ה-Client ID. כך יודעים אם השירות כבוי אצל האתר או אצל המשתמש. */
const siteProject = () => String(process.env.GOOGLE_CLIENT_ID || "").trim().match(/^(\d{6,})-/)?.[1];

export function explain(status: number, error: any, project?: string): ProvisionError {
  const message = String(error?.message || `HTTP ${status}`), reason = JSON.stringify(error?.details ?? "");
  if (/SERVICE_DISABLED/.test(reason) || /has not been used in project|it is disabled/i.test(message)) {
    const [, name, service] = API_NAMES.find(([p]) => p.test(message)) ?? API_NAMES.find(([p, , id]) => p.test(reason) || reason.includes(id)) ?? [null, "Google API", ""], where = message.match(/in project ([\w-]+)/i)?.[1] ?? reason.match(/projects\/([\w-]+)/)?.[1];
    const site = !!where && where === siteProject(), target = site ? where : project ?? where;
    return new ProvisionError(site || !project ? "site_api_disabled" : "user_api_disabled", message, name, service && target ? `https://console.cloud.google.com/apis/library/${service}?project=${encodeURIComponent(target)}` : undefined);
  }
  if (/terms of service/i.test(message)) return new ProvisionError("terms", message);
  if (status === 401) return new ProvisionError("expired", message);
  if (/allotted project quota|project limit|too many projects|exceeded.*project/i.test(message)) return new ProvisionError("project_quota", message);
  if (status === 429 || /quota/i.test(message)) return new ProvisionError("busy", message);
  if (/constraint|org.?policy/i.test(message)) return new ProvisionError("policy", message);
  if (status === 403) return new ProvisionError("denied", message);
  return new ProvisionError("failed", message);
}

export async function advance(token: string, state: KeyState, fetcher: typeof fetch = fetch): Promise<KeyResult> {
  const tries = state.tries ?? 0, project = state.project!;
  /**
   * owner: הבקשה נרשמת על הפרויקט של המשתמש, שבו השירותים הופעלו זה עתה.
   * בלי זה Google בודקת אם השירות פעיל בפרויקט של האתר, ומחזירה "IAM API has not been used in project".
   */
  const call = async (url: string, body?: unknown, owner = false) => {
    const response = await fetcher(url, { method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(owner ? { "x-goog-user-project": project } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000) });
    return { status: response.status, ok: response.ok, data: (await response.json().catch(() => ({}))) as any };
  };
  const failed = (result: { status: number; data: any }) => explain(result.status, result.data.error, state.project);
  /** מנסה דרך הפרויקט של המשתמש, ואם Google לא מרשה זאת, דרך הפרויקט של האתר. */
  const asOwner = async (url: string, body?: unknown) => {
    const first = await call(url, body, true);
    if (first.ok || first.status === 409 || first.status === 401) return first;
    const second = await call(url, body);
    // כששתי הדרכים נכשלות, השגיאה שעל הפרויקט של המשתמש היא זו שאפשר לטפל בה.
    return second.ok || second.status === 409 ? second : first;
  };
  const next = (patch: KeyState, waitMs = 0): KeyResult => ({ state: patch, label: LABELS[patch.step], waitMs });
  /** פרויקט חדש לא מוכר מיד בכל השירותים, ולכן "לא נמצא" ו"אין הרשאה" בדקות הראשונות הם המתנה ולא כישלון. */
  const again = (failure: ProvisionError, retryable: boolean): KeyResult => {
    if (!retryable || tries >= MAX_TRIES) throw failure;
    return next({ ...state, tries: tries + 1 }, 4000);
  };
  // בפרויקט קיים שאין בו הרשאה אין טעם להמתין זמן רב כמו בפרויקט שנוצר עכשיו.
  const fresh = /^voicemaster-/.test(state.project ?? "") || tries < 4;
  const propagating = (failure: ProvisionError) => failure.code === "busy" || failure.code === "user_api_disabled" || (fresh && ["denied", "failed"].includes(failure.code) && /not found|permission|propagat|does not exist|try again|precondition|in progress|concurrent|serviceusage\.services\.use/i.test(failure.message));
  const poll = async (base: string, done: (response: any) => Promise<KeyResult> | KeyResult, owner = false) => {
    const result = await (owner ? asOwner(`${base}/${state.operation}`) : call(`${base}/${state.operation}`));
    if (!result.ok) { const failure = failed(result); return again(failure, propagating(failure) || result.status >= 500); }
    if (result.data.error) throw explain(Number(result.data.error.code) === 7 ? 403 : 400, result.data.error, state.project);
    return result.data.done ? done(result.data.response) : again(new ProvisionError("timeout", `${state.step} did not finish`), true);
  };
  const keyString = async (name: string): Promise<KeyResult> => {
    const result = await asOwner(`https://apikeys.googleapis.com/v2/${name}/keyString`);
    if (!result.ok || !result.data.keyString) throw failed(result);
    return { key: result.data.keyString, project };
  };
  /** אי אפשר ליצור פרויקט: מציעים למשתמש להשתמש באחד מהפרויקטים שכבר יש לו. */
  const offerExisting = async (failure: ProvisionError): Promise<KeyResult> => {
    const found = await call("https://cloudresourcemanager.googleapis.com/v3/projects:search?pageSize=50");
    const projects: ProjectChoice[] = found.ok ? (found.data.projects ?? []).filter((p: any) => p.state === "ACTIVE" && PROJECT.test(p.projectId)).map((p: any) => ({ id: p.projectId, name: String(p.displayName || p.projectId).slice(0, 80), gemini: /^gen-lang-client-/.test(p.projectId) })) : [];
    if (!projects.length) throw failure;
    return { choose: projects.sort((x, y) => Number(y.gemini) - Number(x.gemini)).slice(0, 30), reason: failure.code === "denied" ? "denied" : "quota" };
  };
  const keysUrl = `https://apikeys.googleapis.com/v2/projects/${project}/locations/global/keys`;

  switch (state.step) {
    case "project": {
      // פרויקט ומפתח שכבר נוצרו כאן בעבר משמשים שוב, כדי לא למלא את החשבון בעותקים.
      const found = await call(`https://cloudresourcemanager.googleapis.com/v3/projects:search?query=${encodeURIComponent("id:voicemaster-*")}`);
      if (!found.ok) throw failed(found);
      const mine = (found.data.projects ?? []).find((p: any) => p.state === "ACTIVE" && /^voicemaster-[a-z0-9]{8,}$/.test(p.projectId) && PROJECT.test(p.projectId));
      if (mine) return next({ step: "enable", project: mine.projectId });
      const projectId = `voicemaster-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6).padEnd(4, "0")}`;
      const made = await call("https://cloudresourcemanager.googleapis.com/v3/projects", { projectId, displayName: DISPLAY });
      if (!made.ok) { const failure = failed(made); if (["project_quota", "denied"].includes(failure.code)) return offerExisting(failure); throw failure; }
      return next({ step: "project-wait", project: projectId, operation: made.data.name }, 2500);
    }
    case "project-wait": try { return await poll("https://cloudresourcemanager.googleapis.com/v3", () => next({ step: "enable", project }, 1500)); }
      catch (error) { if (error instanceof ProvisionError && error.code === "project_quota") return offerExisting(error); throw error; }
    case "enable": {
      const result = await asOwner(`https://serviceusage.googleapis.com/v1/projects/${project}/services:batchEnable`, { serviceIds: SERVICES }), { data } = result;
      if (!result.ok) { const failure = failed(result); return again(failure, propagating(failure)); }
      return data.done || !OPERATION.test(String(data.name)) ? next({ step: "account", project }) : next({ step: "enable-wait", project, operation: data.name }, 3000);
    }
    case "enable-wait": return poll("https://serviceusage.googleapis.com/v1", () => next({ step: "account", project }, 2000), true);
    case "account": {
      const result = await asOwner(`https://iam.googleapis.com/v1/projects/${project}/serviceAccounts`, { accountId: ACCOUNT, serviceAccount: { displayName: DISPLAY } });
      if (result.ok || result.status === 409) return next({ step: "key", project }, result.ok ? 2000 : 0);
      const failure = failed(result);
      return again(failure, propagating(failure));
    }
    case "key": {
      const listed = await asOwner(keysUrl);
      const existing = listed.ok ? (listed.data.keys ?? []).find((k: any) => k.displayName === DISPLAY && !k.deleteTime && k.serviceAccountEmail) : undefined;
      if (existing) return keyString(existing.name);
      const result = await asOwner(keysUrl, { displayName: DISPLAY, serviceAccountEmail: `${ACCOUNT}@${project}.iam.gserviceaccount.com`, restrictions: { apiTargets: [{ service: SERVICES[0] }] } });
      if (!result.ok) { const failure = failed(result); return again(failure, propagating(failure)); }
      return next({ step: "key-wait", project, operation: result.data.name }, 1500);
    }
    case "key-wait": return poll("https://apikeys.googleapis.com/v2", (response) => {
      const name = String(response?.name || "");
      if (!/^projects\/[^/?#]+\/locations\/global\/keys\/[^/?#]+$/.test(name)) throw new ProvisionError("failed", "Google did not return a key name");
      return keyString(name);
    }, true);
  }
}
