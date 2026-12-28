import { beforeEach, describe, expect, it, vi } from "vitest";

const store: Record<string, string> = {};
vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } });
const { allTools, deleteCustomTool, fill, validateTool } = await import("../src/lib/agent/customTools");
const { trimHistory } = await import("../src/lib/agent/agent");
const { runTool } = await import("../src/lib/agent/tools");
const { getStudio, undo } = await import("../src/lib/studio/store");

const ctx = { host: () => ({}) as never, signal: new AbortController().signal, progress: () => undefined, confirm: async () => false, depth: 0 };
const run = (name: string, args: unknown) => runTool(allTools(), name, args, ctx);
beforeEach(() => { deleteCustomTool("two_tracks"); });

describe("כלי הסוכן", () => {
  it("לכל כלי שם ייחודי וסכימה תקינה", () => {
    const tools = allTools(), names = tools.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[a-z][a-z0-9_]{0,62}$/);
      for (const key of tool.parameters?.required ?? []) expect(tool.parameters!.properties).toHaveProperty(key);
      expect(JSON.stringify(tool.parameters ?? {})).not.toContain('"items":null');
    }
  });
  it("הצבת ערכים שומרת טיפוסים", () => {
    const scope = { params: { n: 5, list: ["a"] }, steps: [{ clip_id: "x1" }], item: "שלום" };
    expect(fill({ a: "{{n}}", b: "{{list}}", c: "{{steps.0.clip_id}}", d: "קטע {{item}} {{n}}", e: "{{missing}}" }, scope)).toEqual({ a: 5, b: ["a"], c: "x1", d: "קטע שלום 5" });
  });
  it("כלי חדש נבנה, רץ עם לולאה וניתן לביטול", async () => {
    const before = getStudio().project.tracks.length;
    await run("create_tool", { name: "two_tracks", title: "ערוצים", description: "", parameters: [{ name: "names", type: "array", required: true }], steps: [{ tool: "add_track", args_json: '{"role":"voice","name":"{{item}}"}', for_each: "{{names}}" }] });
    await run("two_tracks", { names: ["א", "ב"] });
    expect(getStudio().project.tracks.slice(before).map((t) => t.name)).toEqual(["א", "ב"]);
    expect(undo() && undo()).toBe(true);
    expect(getStudio().project.tracks.length).toBe(before);
  });
  it("כלי חדש אינו יכול לקרוא לעצמו, לכלי לא קיים או לדרוס כלי מובנה", () => {
    const names = allTools().map((t) => t.name);
    expect(() => validateTool({ name: "x", steps: [{ tool: "fetch_url", args_json: "{}" }] }, names)).toThrow();
    expect(() => validateTool({ name: "x", steps: [{ tool: "create_tool", args_json: "{}" }] }, names)).toThrow();
    expect(() => validateTool({ name: "undo", steps: [{ tool: "undo", args_json: "{}" }] }, names)).toThrow();
    expect(() => validateTool({ name: "x", steps: [{ tool: "undo", args_json: "{bad" }] }, names)).toThrow();
  });
  it("ארגומנטים שגויים נדחים ולא משנים את הפרויקט", async () => {
    const { project } = getStudio();
    for (const [name, args] of [["edit_clips", { clips: ["nope"], start: 1 }], ["delete_range", { start: 5, end: 2 }], ["edit_track", { track: "voice", volume_percent: "רועש" }]] as const) await expect(run(name, args)).rejects.toThrow();
    expect(getStudio().project).toBe(project);
  });
  it("קיצור היסטוריה מתחיל תמיד בפניית משתמש", () => {
    const long = Array.from({ length: 40 }, (_, i) => [{ role: "user", parts: [{ text: `${i}` }] }, { role: "model", parts: [{ functionCall: {} }] }, { role: "user", parts: [{ functionResponse: {} }] }, { role: "model", parts: [{ text: "ok" }] }]).flat();
    const cut = trimHistory(long);
    expect(cut.length).toBeLessThanOrEqual(60);
    expect(cut[0].parts[0]).toHaveProperty("text");
    expect(cut[0].role).toBe("user");
  });
});
