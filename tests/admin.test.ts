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
const { cleanPodcasts, storePodcasts } = await import("../api/_lib/podcasts");
const handlers = { admin: (await import("../api/admin")).default, auth: (await import("../api/auth")).default, updates: (await import("../api/updates")).default, contact: (await import("../api/contact")).default, voiceovers: (await import("../api/voiceovers")).default };

async function call(name: keyof typeof handlers, method: string, { user, query = {}, body }: { user?: string; query?: Record<string, string>; body?: unknown } = {}) {
  const out: any = { status: 200, headers: {} };
  const res: any = { setHeader: (k: string, v: any) => { out.headers[k] = v; return res; }, status: (s: number) => { out.status = s; return res; }, json: (b: any) => { out.body = b; return res; }, send: (b: any) => { out.body = b; return res; } };
  await handlers[name]({ method, query, body, url: `/api/${name}`, headers: user ? { cookie: `vm_auth=${storage.signAuth(user)}` } : {} } as any, res);
  return out;
}
const put = (key: string, value: unknown) => files.set(key, JSON.stringify(value)), read = (key: string) => JSON.parse(files.get(key));
const person = (id: string, username: string, role?: string) => { put(storage.usersKey, { ...(files.has(storage.usersKey) ? read(storage.usersKey) : {}), [storage.canonicalUsername(username)]: { userId: id } }); put(storage.profileKey(id), { userId: id, username, createdAt: "2026-01-01T00:00:00Z", ...(role ? { role } : {}) }); };
beforeEach(() => { files.clear(); person("m", "מייבין במקצת"); person("a", "אריה AI", "admin"); person("u", "יעקב", "user"); person("n", "דוד"); });

describe("הרשאות בשרת", () => {
  it("רק שני המנהלים הראשיים הם מנהלים כברירת מחדל", async () => {
    const { body } = await call("admin", "GET", { user: "m" });
    expect(Object.fromEntries(body.users.map((u: any) => [u.userId, u.role]))).toEqual({ m: "admin", a: "admin", u: "user", n: "user" });
    expect(body.users.filter((u: any) => u.founder).map((u: any) => u.userId).sort()).toEqual(["a", "m"]);
  });
  it("אורח, משתמש רגיל ועוגייה מזויפת נחסמים בכל פעולת ניהול", async () => {
    const forged = { user: "u" }, attempts: Array<[keyof typeof handlers, string, any]> = [
      ["admin", "GET", {}], ["admin", "GET", { query: { view: "usage" } }], ["admin", "GET", { query: { view: "podcasts" } }], ["admin", "PATCH", { body: { userId: "u", role: "admin" } }], ["admin", "DELETE", {}],
      ["updates", "POST", { body: { title: "x", body: "y" } }], ["contact", "PATCH", { body: { id: "1", reply: "x" } }], ["contact", "DELETE", { body: { id: "1" } }], ["auth", "GET", { query: { action: "avatar", userId: "a" } }],
    ];
    for (const [name, method, options] of attempts) {
      const regular = await call(name, method, { ...options, ...forged }), guest = await call(name, method, options);
      expect(regular.status, `${name} ${method}`).toBe(403); expect([401, 403]).toContain(guest.status);
    }
    expect(read(storage.profileKey("u")).role).toBe("user");
    const res = await handlers.admin({ method: "GET", query: {}, headers: { cookie: `vm_auth=${storage.signAuth("m").split(".")[0]}.${"0".repeat(64)}` } } as any, { setHeader() {}, status: (s: number) => ({ json: () => s }) } as any);
    expect(res).toBe(403);
  });
  it("משתמש רגיל לא יכול לקבל ניהול דרך גוף הבקשה, והפניות שהוא רואה הן שלו בלבד", async () => {
    put("_system/contacts/index.json", [{ id: "1", userId: "u" }, { id: "2", userId: "n" }]);
    expect((await call("contact", "GET", { user: "u", body: { role: "admin" }, query: { role: "admin" } })).body.contacts.map((c: any) => c.id)).toEqual(["1"]);
  });
  it("שינוי הרשאה חל מיד, נרשם ביומן, ואי אפשר לנעול את המנהלים", async () => {
    expect((await call("admin", "PATCH", { user: "m", body: { userId: "u", role: "admin" } })).body.user.role).toBe("admin");
    expect((await call("admin", "GET", { user: "u" })).status).toBe(200);
    expect((await call("admin", "PATCH", { user: "u", body: { userId: "m", role: "user" } })).status).toBe(400);
    expect((await call("admin", "PATCH", { user: "u", body: { userId: "a", role: "user" } })).status).toBe(400);
    expect((await call("admin", "PATCH", { user: "u", body: { userId: "u", role: "user" } })).status).toBe(400);
    expect((await call("admin", "PATCH", { user: "m", body: { userId: "u", role: "owner" } })).status).toBe(400);
    expect((await call("admin", "PATCH", { user: "m", body: { userId: "u", role: "user" } })).status).toBe(200);
    expect((await call("admin", "GET", { user: "u" })).status).toBe(403);
    expect((await call("admin", "GET", { user: "m" })).body.audit.map((a: any) => `${a.by}:${a.user}:${a.from}>${a.to}`)).toEqual(["מייבין במקצת:יעקב:admin>user", "מייבין במקצת:יעקב:user>admin"]);
    expect(read(storage.profileKey("m")).role).toBeUndefined();
  });
  it("הרשמה בשם של מנהל ראשי נותנת ניהול רק כשאין עדיין מנהל", async () => {
    files.clear(); person("u", "יעקב", "user");
    const register = (username: string) => call("auth", "POST", { query: { action: "register" }, body: { username, password: "123456", role: "admin" } });
    expect((await register("אריה AI")).body.user.role).toBe("admin");
    expect((await register("מייבין במקצת")).body.user.role).toBe("user");
    expect((await register("משתמש חדש")).body.user.role).toBe("user");
  });
});

describe("רישום פודקאסטים", () => {
  const one = { id: "11111111-aaaa", createdAt: 1_790_000_000_000, duration: 125.4, provider: "gemini", characters: 900, title: "פרק <b>ראשון</b>", model: "gemini-3.8-flash-tts", voices: ["Charon", "Puck"], style: "podcast", turns: 12, cost: 0.03, sourceText: "סודי" };
  it("נשמר עם פרטי ההפקה, בלי התסריט, ומוצג למנהל", async () => {
    vi.setSystemTime(1_800_000_000_000);
    const saved = await call("voiceovers", "POST", { user: "u", body: { kind: "podcast", characters: 900, podcast: one } });
    expect(saved.body.recorded).toBe(true);
    const { body } = await call("admin", "GET", { user: "a", query: { view: "podcasts" } });
    expect(body).toMatchObject({ total: 1, podcasts: [{ userId: "u", duration: 125, provider: "gemini", characters: 900, voices: ["Charon", "Puck"], turns: 12 }] });
    expect(body.podcasts[0].title).not.toMatch(/[<>]/); expect(JSON.stringify([...files.values()])).not.toContain("סודי");
    vi.useRealTimers();
  });
  it("רישום חוזר אינו מכפיל ואינו משנה את הסטטיסטיקה", async () => {
    await call("voiceovers", "POST", { user: "u", body: { kind: "podcast", characters: 900, podcast: one } });
    const before = files.get("_system/stats.json");
    expect((await call("voiceovers", "POST", { user: "u", body: { kind: "podcasts", podcasts: [one, { ...one, id: "22222222-bbbb" }] } })).body.added).toBe(1);
    expect(files.get("_system/stats.json")).toBe(before);
    expect((await call("admin", "GET", { user: "m", query: { view: "podcasts" } })).body.total).toBe(2);
    expect((await call("voiceovers", "POST", { body: { kind: "podcasts", podcasts: [one] } })).status).toBe(401);
  });
  it("קלט פגום נדחה, וזמן עתידי מתוקן", async () => {
    expect(cleanPodcasts([null, { id: "x" }, { ...one, id: "../../etc" }, { ...one, provider: "other" }])).toEqual([]);
    expect(cleanPodcasts([{ ...one, createdAt: 9e15, duration: -4, cost: "abc" }], 1_800_000_000_000)[0]).toMatchObject({ createdAt: 1_800_000_000_000, duration: 0 });
    expect(await storePodcasts("u", [])).toBe(0);
  });
});
