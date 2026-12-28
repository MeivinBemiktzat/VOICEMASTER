import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.VOICEMASTER_SESSION_SECRET = "test-secret"; process.env.GOOGLE_CLIENT_ID = "client"; process.env.GOOGLE_CLIENT_SECRET = "x";
Object.assign(process.env, { HF_STORAGE_NAMESPACE: "me", HF_STORAGE_BUCKET: "data", HF_S3_ACCESS_KEY_ID: "HFAKx", HF_S3_SECRET_ACCESS_KEY: "y" });
const files = new Map<string, any>(), sent: string[] = [];
let s3Error: any = null;
vi.mock("@aws-sdk/client-s3", () => {
  const command = (kind: string) => class { kind = kind; constructor(public input: any) {} };
  return {
    S3Client: class { async send(c: any) {
      sent.push(c.kind);
      if (s3Error) throw s3Error;
      const key = c.input?.Key;
      if (c.kind === "Put") return void files.set(key, c.input.Body);
      if (c.kind === "Delete") return void files.delete(key);
      if (c.kind === "Get" || c.kind === "Head") { if (!files.has(key)) throw Object.assign(new Error("missing"), { name: "NoSuchKey" }); return { Body: { transformToString: async () => String(files.get(key)) } }; }
      return { Contents: [], Buckets: [{ Name: "other" }] };
    } },
    GetObjectCommand: command("Get"), PutObjectCommand: command("Put"), DeleteObjectCommand: command("Delete"), HeadObjectCommand: command("Head"), ListObjectsV2Command: command("List"), ListBucketsCommand: command("Buckets"),
  };
});
const { storageTargets } = await import("../api/_lib/storageConfig");
const storage = await import("../api/_lib/storage");
const { freeUsername, signInWithGoogle } = await import("../api/_lib/accounts");
const { authorizeUrl, newState, readIdentity, safePath } = await import("../api/_lib/googleOAuth");
const { advance, readState } = await import("../api/_lib/googleKeys");
beforeEach(() => { files.clear(); sent.length = 0; s3Error = null; });

describe("אחסון", () => {
  it("שגיאת Bucket חסר אינה נחשבת לקובץ חסר", async () => {
    s3Error = Object.assign(new Error('{"error":"Repository not found"}'), { name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
    await expect(storage.checkStorage()).rejects.toMatchObject({ code: "STORAGE_BUCKET" });
    await expect(storage.getJson("a")).rejects.toMatchObject({ code: "STORAGE_BUCKET" });
    s3Error = null;
    expect(await storage.getJson("a")).toBeNull(); // החיבור מתאושש בלי הפעלה מחדש
  });
  it("כל צורה של כתובת מובילה לאותו מקום", () => {
    const base = { HF_STORAGE_NAMESPACE: "me", HF_STORAGE_BUCKET: "data" }, expected = { endpoint: "https://s3.hf.co/me", namespace: "me", bucket: "data" };
    for (const HF_S3_ENDPOINT of [undefined, "https://s3.hf.co", "https://s3.hf.co/", "s3.hf.co", "https://s3.hf.co/me", "https://me.s3.hf.co"]) expect(storageTargets({ ...base, HF_S3_ENDPOINT })[0]).toEqual(expected);
    expect(storageTargets({ HF_STORAGE_NAMESPACE: "https://huggingface.co/me", HF_STORAGE_BUCKET: "https://huggingface.co/buckets/me/data" })).toEqual([expected]);
    expect(storageTargets({ HF_STORAGE_NAMESPACE: "me/data", HF_STORAGE_BUCKET: "hf://buckets/me/data" })).toEqual([expected]);
    expect(storageTargets({ ...base, HF_STORAGE_NAMESPACE: "Display", HF_S3_ENDPOINT: "https://s3.hf.co/me" }).map((t) => t.namespace)).toEqual(["Display", "me"]);
    expect(storageTargets({ ...base, HF_S3_ENDPOINT: "https://minio.example/x" })[0].endpoint).toBe("https://minio.example/x/me");
  });
  it("עוגייה מוצפנת נקראת, פגה ומזהה שינוי", () => {
    const sealed = storage.seal({ token: "abc" }, 60);
    expect(sealed).not.toContain("abc");
    expect(storage.unseal<any>(sealed).token).toBe("abc");
    expect(storage.unseal(sealed.slice(0, -2) + (sealed.endsWith("AA") ? "BB" : "AA"))).toBeNull();
    expect(storage.unseal(storage.seal({ a: 1 }, -1))).toBeNull();
  });
});

describe("התחברות עם Google", () => {
  const me = { sub: "123456789", name: "ישראל ישראלי", email: "a@example.com" };
  it("כניסה ראשונה פותחת חשבון, והבאה חוזרת אליו", async () => {
    const first = await signInWithGoogle(me, null), again = await signInWithGoogle({ ...me, name: "שם אחר" }, null);
    expect(first).toMatchObject({ role: "user", googleSub: me.sub });
    expect((again as any).userId).toBe((first as any).userId);
    expect(Object.keys(JSON.parse(files.get(storage.usersKey)))).toHaveLength(1);
  });
  it("חיבור לחשבון קיים שומר על החשבון, ואי אפשר לחבר לשניים", async () => {
    for (const id of ["u1", "u2"]) await storage.putJson(storage.profileKey(id), { userId: id, username: id, role: "admin", createdAt: "", updatedAt: "" });
    expect(await signInWithGoogle(me, "u1")).toMatchObject({ userId: "u1", role: "admin" });
    expect(await signInWithGoogle(me, "u2")).toBe("linked_elsewhere");
    expect(await signInWithGoogle(me, null)).toMatchObject({ userId: "u1" });
  });
  it("שם מ-Google לא מקנה ניהול ולא תופס שם קיים", async () => {
    expect(storage.seededAdminUsername(freeUsername("אריה AI", {}))).toBe(false);
    expect(freeUsername("דוד כהן", { "דוד-כהן": { userId: "x" } })).toBe("דוד-כהן-2");
    expect(((await signInWithGoogle({ ...me, name: "אריה AI" }, null)) as any).role).toBe("user");
  });
  it("אסימון של אתר אחר או שפג נדחה, וההפניה נשארת באתר", () => {
    const token = (claims: object) => `a.${Buffer.from(JSON.stringify({ aud: "client", iss: "https://accounts.google.com", exp: Date.now() / 1000 + 60, sub: "123456", ...claims })).toString("base64url")}.c`;
    expect(readIdentity(token({})).sub).toBe("123456");
    for (const bad of [{ aud: "other" }, { exp: 1 }, { iss: "https://evil" }, { sub: "../x" }]) expect(() => readIdentity(token(bad))).toThrow();
    expect(["/settings", "//evil.com", "https://evil.com", "/\\evil", undefined].map(safePath)).toEqual(["/settings", "/", "/", "/", "/"]);
    expect(authorizeUrl(newState("login", "/"), "https://x/cb")).not.toContain("cloud-platform");
  });
});

describe("העברה דרך דומיין רשום", () => {
  const req = { headers: { host: "voicemaster-studio.vercel.app" } };
  it("בלי הגדרה הכתובת היא של האתר, ועם הגדרה של ההעברה", async () => {
    const { redirectUri } = await import("../api/_lib/googleOAuth");
    expect(redirectUri(req)).toBe("https://voicemaster-studio.vercel.app/api/google/callback");
    expect(newState("login", "/", req).state).not.toContain(".");
    process.env.GOOGLE_RELAY_URL = "https://relay.example/api/auth/google/callback";
    expect(redirectUri(req)).toBe("https://relay.example/api/auth/google/callback");
    expect(Buffer.from(newState("login", "/", req).state.split(".")[1], "base64url").toString()).toBe("voicemaster-studio.vercel.app");
    delete process.env.GOOGLE_RELAY_URL;
  });
});

describe("הנפקת מפתח", () => {
  const google = (overrides: Record<string, any> = {}) => {
    const calls: Array<{ url: string; body: any }> = [];
    return { calls, fetcher: (async (url: string, init: any) => {
      calls.push({ url, body: init.body && JSON.parse(init.body) });
      const hit = Object.entries({ "projects:search": {}, "v3/projects": { name: "operations/cp.1" }, "v3/operations": { done: true, response: {} }, batchEnable: { name: "operations/en.1" }, "v1/operations": { done: true }, serviceAccounts: {}, keyString: { keyString: "AQ.secret" }, "global/keys": init.method === "POST" ? { name: "operations/k.1" } : { keys: [] }, "v2/operations": { done: true, response: { name: "projects/1/locations/global/keys/abc" } }, ...overrides }).find(([part]) => url.includes(part))![1];
      return new Response(JSON.stringify(hit), { status: hit.error?.code ?? 200 });
    }) as any };
  };
  const runAll = async (fetcher: any) => { let state = readState({}); for (let i = 0; i < 20; i++) { const r = await advance("t", state, fetcher); if ("key" in r) return r; state = readState(JSON.parse(JSON.stringify(r.state))); } throw new Error("no key"); };
  it("המסלול המלא מסתיים במפתח שמוגבל ל-Gemini וקשור לחשבון שירות", async () => {
    const { calls, fetcher } = google(), result = await runAll(fetcher);
    expect(result.key).toBe("AQ.secret");
    const body = calls.find((c) => c.url.endsWith("global/keys") && c.body)!.body;
    expect(body.restrictions).toEqual({ apiTargets: [{ service: "generativelanguage.googleapis.com" }] });
    expect(body.serviceAccountEmail).toMatch(/^voicemaster-gemini@voicemaster-[a-z0-9]+\.iam\.gserviceaccount\.com$/);
    expect(calls.filter((c) => c.url.endsWith("v3/projects"))).toHaveLength(1);
  });
  it("פרויקט ומפתח קיימים משמשים שוב", async () => {
    const { calls, fetcher } = google({ "projects:search": { projects: [{ projectId: "voicemaster-abcd1234", state: "ACTIVE" }] }, keyString: { keyString: "AQ.old" }, "global/keys": { keys: [{ name: "projects/1/locations/global/keys/old", displayName: "VoiceMaster", serviceAccountEmail: "x" }] } });
    expect((await runAll(fetcher)).key).toBe("AQ.old");
    expect(calls.some((c) => c.url.endsWith("v3/projects"))).toBe(false);
  });
  it("כל כישלון מוסבר, ופרויקט חדש שעוד לא מוכר גורם להמתנה", async () => {
    const fail = (code: number, message: string) => google({ "projects:search": { error: { code, message } } }).fetcher;
    await expect(advance("t", { step: "project" }, fail(403, "Cloud Resource Manager API has not been used in project 1 before or it is disabled"))).rejects.toMatchObject({ code: "site_api_disabled" });
    await expect(advance("t", { step: "project" }, fail(403, "Callers must accept Terms of Service"))).rejects.toMatchObject({ code: "terms" });
    await expect(advance("t", { step: "project" }, fail(401, "invalid"))).rejects.toMatchObject({ code: "expired" });
    const waiting = google({ batchEnable: { error: { code: 403, message: "Project not found or permission denied" } } });
    expect(await advance("t", { step: "enable", project: "voicemaster-abcd1234" }, waiting.fetcher)).toMatchObject({ state: { step: "enable", tries: 1 } });
  });
  it("מצב שהגיע מהדפדפן אינו יכול לשנות את הכתובת", () => {
    for (const bad of [{ step: "enable", project: "../x" }, { step: "key-wait", project: "voicemaster-abcd1234", operation: "operations/../../x" }, { step: "constructor" }, { step: "key" }]) expect(() => readState(bad)).toThrow();
  });
});
