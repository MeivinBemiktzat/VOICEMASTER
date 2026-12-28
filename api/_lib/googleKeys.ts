/**
 * הנפקת מפתח Gemini בחשבון Google של המשתמש: פרויקט, הפעלת Gemini API, חשבון שירות, ומפתח שמוגבל ל-Gemini בלבד.
 * Google דוחה מפתחות לא מוגבלים, ולכן המפתח קשור לחשבון שירות.
 * כל קריאה מבצעת שלב קצר אחד ומחזירה את המצב הבא, כדי לא לחרוג מזמן הריצה של הפונקציה.
 */
export interface KeyState { step: "project" | "project-wait" | "enable" | "enable-wait" | "account" | "key" | "key-wait"; project?: string; operation?: string; tries?: number }
export type KeyResult = { state: KeyState; label: string; waitMs: number } | { key: string; project: string };
export class ProvisionError extends Error { constructor(readonly code: string, message: string) { super(message); } }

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

function explain(status: number, error: any): ProvisionError {
  const message = String(error?.message || `HTTP ${status}`), reason = JSON.stringify(error?.details ?? "");
  // ה-API כבוי בפרויקט של האתר עצמו (זה שממנו הגיע ה-Client ID), ורק בעל האתר יכול להפעיל אותו.
  if (/SERVICE_DISABLED/.test(reason) || /has not been used in project|it is disabled/i.test(message)) return new ProvisionError("site_api_disabled", message);
  if (/terms of service/i.test(message)) return new ProvisionError("terms", message);
  if (status === 401) return new ProvisionError("expired", message);
  if (status === 429 || /quota|project limit|too many projects/i.test(message)) return new ProvisionError("quota", message);
  if (/constraint|org.?policy/i.test(message)) return new ProvisionError("policy", message);
  if (status === 403) return new ProvisionError("denied", message);
  return new ProvisionError("failed", message);
}

export async function advance(token: string, state: KeyState, fetcher: typeof fetch = fetch): Promise<KeyResult> {
  const call = async (url: string, body?: unknown) => {
    const response = await fetcher(url, { method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000) });
    return { status: response.status, ok: response.ok, data: (await response.json().catch(() => ({}))) as any };
  };
  const next = (patch: KeyState, waitMs = 0): KeyResult => ({ state: patch, label: LABELS[patch.step], waitMs });
  const tries = state.tries ?? 0, project = state.project!;
  /** פרויקט חדש לא מוכר מיד בכל השירותים, ולכן "לא נמצא" ו"אין הרשאה" בדקות הראשונות הם המתנה ולא כישלון. */
  const again = (failure: ProvisionError, retryable: boolean): KeyResult => {
    if (!retryable || tries >= MAX_TRIES) throw failure;
    return next({ ...state, tries: tries + 1 }, 4000);
  };
  const propagating = (failure: ProvisionError) => ["denied", "failed"].includes(failure.code) && /not found|permission|propagat|does not exist|try again|precondition|in progress|concurrent/i.test(failure.message);
  const poll = async (base: string, done: (response: any) => Promise<KeyResult> | KeyResult) => {
    const { ok, status, data } = await call(`${base}/${state.operation}`);
    if (!ok) { const failure = explain(status, data.error); return again(failure, propagating(failure) || status >= 500); }
    if (data.error) throw explain(Number(data.error.code) === 7 ? 403 : 400, data.error);
    return data.done ? done(data.response) : again(new ProvisionError("timeout", `${state.step} did not finish`), true);
  };
  const keyString = async (name: string): Promise<KeyResult> => {
    const { ok, status, data } = await call(`https://apikeys.googleapis.com/v2/${name}/keyString`);
    if (!ok || !data.keyString) throw explain(status, data.error);
    return { key: data.keyString, project };
  };
  const keysUrl = `https://apikeys.googleapis.com/v2/projects/${project}/locations/global/keys`;

  switch (state.step) {
    case "project": {
      // פרויקט ומפתח שכבר נוצרו כאן בעבר משמשים שוב, כדי לא למלא את החשבון בעותקים.
      const found = await call(`https://cloudresourcemanager.googleapis.com/v3/projects:search?query=${encodeURIComponent("id:voicemaster-*")}`);
      if (!found.ok) throw explain(found.status, found.data.error);
      const mine = (found.data.projects ?? []).find((p: any) => p.state === "ACTIVE" && /^voicemaster-[a-z0-9]{8,}$/.test(p.projectId) && PROJECT.test(p.projectId));
      if (mine) return next({ step: "enable", project: mine.projectId });
      const projectId = `voicemaster-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6).padEnd(4, "0")}`;
      const made = await call("https://cloudresourcemanager.googleapis.com/v3/projects", { projectId, displayName: DISPLAY });
      if (!made.ok) throw explain(made.status, made.data.error);
      return next({ step: "project-wait", project: projectId, operation: made.data.name }, 2500);
    }
    case "project-wait": return poll("https://cloudresourcemanager.googleapis.com/v3", () => next({ step: "enable", project }, 1500));
    case "enable": {
      const { ok, status, data } = await call(`https://serviceusage.googleapis.com/v1/projects/${project}/services:batchEnable`, { serviceIds: SERVICES });
      if (!ok) { const failure = explain(status, data.error); return again(failure, propagating(failure)); }
      return data.done || !OPERATION.test(String(data.name)) ? next({ step: "account", project }) : next({ step: "enable-wait", project, operation: data.name }, 3000);
    }
    case "enable-wait": return poll("https://serviceusage.googleapis.com/v1", () => next({ step: "account", project }));
    case "account": {
      const { ok, status, data } = await call(`https://iam.googleapis.com/v1/projects/${project}/serviceAccounts`, { accountId: ACCOUNT, serviceAccount: { displayName: DISPLAY } });
      if (ok || status === 409) return next({ step: "key", project }, ok ? 2000 : 0);
      const failure = explain(status, data.error);
      // השירות הופעל זה עתה בפרויקט של המשתמש, ולוקח לו רגע להתעדכן.
      return again(failure, propagating(failure) || (failure.code === "site_api_disabled" && failure.message.includes(project)));
    }
    case "key": {
      const listed = await call(keysUrl);
      const existing = listed.ok ? (listed.data.keys ?? []).find((k: any) => k.displayName === DISPLAY && !k.deleteTime && k.serviceAccountEmail) : undefined;
      if (existing) return keyString(existing.name);
      const { ok, status, data } = await call(keysUrl, { displayName: DISPLAY, serviceAccountEmail: `${ACCOUNT}@${project}.iam.gserviceaccount.com`, restrictions: { apiTargets: [{ service: SERVICES[0] }] } });
      if (!ok) { const failure = explain(status, data.error); return again(failure, propagating(failure) || (failure.code === "site_api_disabled" && failure.message.includes(project))); }
      return next({ step: "key-wait", project, operation: data.name }, 1500);
    }
    case "key-wait": return poll("https://apikeys.googleapis.com/v2", (response) => {
      const name = String(response?.name || "");
      if (!/^projects\/[^/?#]+\/locations\/global\/keys\/[^/?#]+$/.test(name)) throw new ProvisionError("failed", "Google did not return a key name");
      return keyString(name);
    });
  }
}
