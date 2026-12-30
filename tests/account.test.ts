import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.VOICEMASTER_SESSION_SECRET = "test-secret";
Object.assign(process.env, { HF_STORAGE_NAMESPACE: "me", HF_STORAGE_BUCKET: "data", HF_S3_ACCESS_KEY_ID: "HFAKx", HF_S3_SECRET_ACCESS_KEY: "y" });
const files = new Map<string, any>();
vi.mock("@aws-sdk/client-s3", () => {
  const command = (kind: string) => class { kind = kind; constructor(public input: any) {} };
  return {
    S3Client: class { async send(c: any) {
      const key = c.input?.Key;
      if (c.kind === "Put") return void files.set(key, c.input.Body);
      if (c.kind === "Delete") return void files.delete(key);
      if (c.kind === "Get" || c.kind === "Head") { if (!files.has(key)) throw Object.assign(new Error("missing"), { name: "NoSuchKey" }); return { Body: { transformToString: async () => String(files.get(key)) } }; }
      return { Contents: [...files.keys()].filter((k) => k.startsWith(c.input?.Prefix ?? "")).map((Key) => ({ Key })), Buckets: [] };
    } },
    GetObjectCommand: command("Get"), PutObjectCommand: command("Put"), DeleteObjectCommand: command("Delete"), HeadObjectCommand: command("Head"), ListObjectsV2Command: command("List"), ListBucketsCommand: command("Buckets"),
  };
});
const storage = await import("../api/_lib/storage");
const { redact } = await import("../api/_lib/feedback");
const handlers = { admin: (await import("../api/admin")).default, auth: (await import("../api/auth")).default, events: (await import("../api/events")).default, updates: (await import("../api/updates")).default, contact: (await import("../api/contact")).default, voiceovers: (await import("../api/voiceovers")).default, yemot: (await import("../api/yemot")).default };
async function call(name: keyof typeof handlers, method: string, { user, at, cookie, query = {}, body }: { user?: string; at?: number; cookie?: string; query?: Record<string, string>; body?: unknown } = {}) {
  const out: any = { status: 200, headers: {} };
  const res: any = { setHeader: (k: string, v: any) => { out.headers[k] = v; return res; }, status: (s: number) => { out.status = s; return res; }, json: (b: any) => { out.body = b; return res; }, send: (b: any) => { out.body = b; return res; }, end: () => res };
  await handlers[name]({ method, query, body, url: `/api/${name}`, socket: {}, headers: cookie ? { cookie } : user ? { cookie: `vm_auth=${storage.signAuth(user, at)}` } : {} } as any, res);
  return out;
}
const put = (key: string, value: unknown) => files.set(key, JSON.stringify(value)), read = (key: string) => JSON.parse(files.get(key));
const cookieOf = (r: any) => String(r.headers["Set-Cookie"]).split(";")[0];
const register = async (username: string, password = "abc12345") => { const r = await call("auth", "POST", { query: { action: "register" }, body: { username, password } }); return { id: r.body.user.userId as string, cookie: cookieOf(r) }; };
const login = (username: string, password: string) => call("auth", "POST", { query: { action: "login" }, body: { username, password } });
const limit = (userId: string, access: unknown, user = "boss") => call("admin", "PATCH", { user, body: { userId, access } });
beforeEach(() => { files.clear(); put(storage.usersKey, { boss: { userId: "boss" } }); put(storage.profileKey("boss"), { userId: "boss", username: "boss", role: "admin" }); });

describe("חשבון אישי", () => {
  it("פרטים נשמרים, ערך לא תקין נדחה, ושם המשתמש לא משתנה", async () => {
    const { cookie, id } = await register("דניאל");
    expect((await call("auth", "POST", { cookie, query: { action: "details" }, body: { fullName: " דניאל  כהן ", email: "d@example.com", phone: "03-1234567", username: "אחר", role: "admin" } })).body.details).toEqual({ fullName: "דניאל כהן", email: "d@example.com", phone: "03-1234567" });
    expect((await call("auth", "POST", { cookie, query: { action: "details" }, body: { email: "x" } })).status).toBe(400);
    expect((await call("auth", "GET", { cookie, query: { action: "account" } })).body).toMatchObject({ hasPassword: true, details: { fullName: "דניאל כהן" } });
    expect(read(storage.profileKey(id)).username).toBe("דניאל");
    expect((await call("auth", "GET", { query: { action: "account" } })).status).toBe(401);
  });
  it("החלפת סיסמה דורשת את הנוכחית, מנתקת מכשירים אחרים ומשאירה את הנוכחי", async () => {
    const { cookie, id } = await register("דניאל"), change = (body: unknown, c = cookie) => call("auth", "POST", { cookie: c, query: { action: "password" }, body });
    expect((await change({ current: "wrong", next: "newpass99" })).status).toBe(403);
    expect((await change({ current: "abc12345", next: "short" })).status).toBe(400);
    await new Promise((r) => setTimeout(r, 5));
    const done = await change({ current: "abc12345", next: "newpass99" });
    expect(done.status).toBe(200); expect(JSON.stringify(done.body)).not.toContain("newpass99");
    expect((await call("auth", "GET", { cookie, query: { action: "me" } })).status).toBe(401);
    expect((await call("auth", "GET", { cookie: cookieOf(done), query: { action: "me" } })).body.user.userId).toBe(id);
    expect((await login("דניאל", "abc12345")).status).toBe(401); expect((await login("דניאל", "newpass99")).status).toBe(200);
    expect(JSON.stringify([...files.values()])).not.toContain("newpass99");
  });
  it("חשבון Google בלי סיסמה קובע אותה רק אחרי התחברות טרייה", async () => {
    put(storage.usersKey, { ...read(storage.usersKey), gil: { userId: "g" } }); put(storage.profileKey("g"), { userId: "g", username: "gil", googleSub: "1" });
    const set = (at: number) => call("auth", "POST", { user: "g", at, query: { action: "password" }, body: { next: "newpass99" } });
    expect((await set(Date.now() - 3_600_000)).body.code).toBe("REAUTH"); expect((await set(Date.now())).status).toBe(200);
  });
  it("ניחוש סיסמאות נעצר אחרי עשרה ניסיונות", async () => {
    await register("דניאל");
    for (let i = 0; i < 10; i++) expect((await login("דניאל", `bad${i}`)).status).toBe(401);
    expect((await login("דניאל", "abc12345")).status).toBe(429);
  });
});

describe("חסימות והגבלות", () => {
  it("חסימה מלאה נאכפת מיד בכל השרת, עם סיבה ועם אפשרות ערעור, וניתנת להסרה", async () => {
    const { id, cookie } = await register("דניאל");
    expect((await limit(id, { on: true })).status).toBe(400);
    expect((await limit(id, { on: true, reason: "ספאם" })).body.access.blocked).toMatchObject({ reason: "ספאם", by: "boss" });
    for (const [name, method, query] of [["auth", "GET", { action: "me" }], ["auth", "POST", { action: "details" }], ["voiceovers", "GET", {}], ["events", "POST", {}], ["updates", "POST", {}]] as const) { const r = await call(name, method, { cookie, query: query as any, body: {} }); expect(r.status, `${name} ${method}`).toBe(403); }
    expect((await call("auth", "GET", { cookie, query: { action: "me" } })).body).toMatchObject({ code: "BLOCKED", reason: "ספאם" });
    expect((await call("contact", "POST", { cookie, body: { type: "פנייה אחרת", body: "ערעור" } })).status).toBeLessThan(300);
    expect((await limit(id, { on: false })).status).toBe(200);
    expect((await call("auth", "GET", { cookie, query: { action: "me" } })).status).toBe(200);
    expect((await call("admin", "GET", { user: "boss" })).body.actions.map((a: any) => a.action)).toEqual(["unblock", "block"]);
  });
  it("הגבלת פעולה אחת לא פוגעת בשאר, והתוקף פג לבד", async () => {
    const { id, cookie } = await register("דניאל"), save = (kind: string) => call("voiceovers", "POST", { cookie, body: { kind, characters: 5 } }), permit = (feature: string) => call("auth", "GET", { cookie, query: { action: "permit", feature } });
    await limit(id, { on: true, feature: "podcast", reason: "שימוש חריג" });
    expect((await save("podcast")).body).toMatchObject({ code: "RESTRICTED", feature: "podcast" }); expect((await save("narration")).status).toBeLessThan(300);
    expect((await permit("podcast")).status).toBe(403); expect((await permit("narration")).status).toBe(200);
    expect((await call("auth", "GET", { cookie, query: { action: "me" } })).body.user.restrictions).toEqual({ podcast: { reason: "שימוש חריג" } });
    const access = read(storage.accessKey(id)); access.features.podcast.until = new Date(Date.now() - 1000).toISOString(); put(storage.accessKey(id), access);
    expect((await permit("podcast")).status).toBe(200);
  });
  it("מנהל אינו ניתן להגבלה, ומשתמש רגיל אינו יכול להגביל", async () => {
    const { id } = await register("דניאל");
    expect((await limit("boss", { on: true, reason: "xx" })).status).toBe(400);
    expect((await limit("boss", { on: true, reason: "xx" }, id)).status).toBe(403);
    expect((await limit(id, { on: true, feature: "role", reason: "xx" })).status).toBe(400);
  });
});

describe("משוב", () => {
  it("נשמר פעם אחת לכל תשובה, בלי מפתחות וסיסמאות, ומוצג למנהלים בלבד", async () => {
    const { cookie } = await register("דניאל"), send = (body: any) => call("events", "POST", { cookie, query: { action: "feedback" }, body: { id: "answer-12345", ...body } });
    const key = "AIza" + "x".repeat(35);
    expect((await send({ value: "down", reasons: ["ארוך מדי", "מומצא"], note: `המפתח ${key}`, question: "הסיסמה שלי: abc123", tools: ["get_state", "<b>"] })).status).toBeLessThan(300);
    expect((await call("admin", "GET", { cookie, query: { view: "feedback" } })).status).toBe(403);
    const list = async () => (await call("admin", "GET", { user: "boss", query: { view: "feedback" } })).body.items;
    expect((await list())[0]).toMatchObject({ value: "down", reasons: ["ארוך מדי"], tools: ["get_state"] }); expect(JSON.stringify(await list())).not.toMatch(/AIza|abc123/);
    await send({ value: "up" }); expect(await list()).toHaveLength(1); expect((await list())[0].value).toBe("up");
    await send({ value: "none" }); expect(await list()).toHaveLength(0);
    expect((await call("events", "POST", { query: { action: "feedback" }, body: { id: "answer-12345", value: "up" } })).status).toBe(401);
  });
  it("מסיר סודות ומשאיר טקסט רגיל", () => { expect(redact("סיסמה 1234 קריינות")).toBe("סיסמה [הוסר] קריינות"); expect(redact("הקריינות נשמעת טוב")).toBe("הקריינות נשמעת טוב"); });
});
