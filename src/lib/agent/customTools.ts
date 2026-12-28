import type { AgentTool, Schema } from "./types";
import { builtInTools, runTool } from "./tools";

/**
 * כלים שהסוכן בונה לעצמו: רצף קריאות לכלים קיימים, עם פרמטרים.
 * אלה נתונים בלבד. לא מורץ כאן קוד, ולכן כלי חדש לעולם אינו יכול לחרוג ממה שמותר לסוכן.
 */
export interface ToolParam { name: string; type: "string" | "number" | "boolean" | "array"; description: string; required?: boolean }
export interface ToolStep { tool: string; args: Record<string, unknown>; for_each?: string }
export interface CustomTool { name: string; title: string; description: string; params: ToolParam[]; steps: ToolStep[]; createdAt: number }

const KEY = "voicemaster_agent_tools";
const MANAGE = new Set(["create_tool", "delete_tool"]);
let saved: CustomTool[] = (() => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } })();
const listeners = new Set<() => void>();
export const customTools = () => saved;
export const subscribeTools = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function store(next: CustomTool[]) { saved = next; localStorage.setItem(KEY, JSON.stringify(next)); listeners.forEach((l) => l()); }
export const deleteCustomTool = (name: string) => store(saved.filter((t) => t.name !== name));

type Scope = { params: Record<string, unknown>; steps: unknown[]; item?: unknown };
function lookup(path: string, scope: Scope): unknown {
  const parts = path.trim().split("."), root = parts[0] === "item" ? scope.item : parts[0] === "steps" ? scope.steps : scope.params[parts[0]];
  return parts.slice(1).reduce<any>((value, key) => value?.[key], root);
}
/** מציב ערכים ב-{{param}}, ב-{{steps.0.clip_id}} וב-{{item}}. ערך שלם שומר על הטיפוס שלו. */
export function fill(value: unknown, scope: Scope): unknown {
  if (typeof value === "string") {
    const whole = /^\{\{([^{}]+)\}\}$/.exec(value.trim());
    if (whole) return lookup(whole[1], scope);
    return value.replace(/\{\{([^{}]+)\}\}/g, (_m, path) => { const v = lookup(path, scope); return v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); });
  }
  if (Array.isArray(value)) return value.map((v) => fill(v, scope));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, scope)]).filter(([, v]) => v !== undefined));
  return value;
}

export function validateTool(input: any, existing: string[]): CustomTool {
  const name = String(input?.name || "").trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50);
  if (!/^[a-z]/.test(name)) throw new Error("שם הכלי חייב להיות באנגלית ולהתחיל באות, למשל polish_narration.");
  if (builtInTools.some((t) => t.name === name) || MANAGE.has(name)) throw new Error("השם שמור לכלי מובנה.");
  const steps = (Array.isArray(input?.steps) ? input.steps : []).map((s: any): ToolStep => {
    let args = s?.args ?? s?.args_json ?? {};
    if (typeof args === "string") { try { args = JSON.parse(args || "{}"); } catch { throw new Error(`ה-args_json של השלב ${s?.tool} אינו JSON תקין.`); } }
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error(`ה-args_json של השלב ${s?.tool} חייב להיות אובייקט.`);
    const tool = String(s?.tool || "");
    if (MANAGE.has(tool) || tool === name || !existing.includes(tool)) throw new Error(`השלב מפנה לכלי שאינו קיים או אסור: ${tool}`);
    return { tool, args, ...(s.for_each ? { for_each: String(s.for_each) } : {}) };
  });
  if (!steps.length || steps.length > 25) throw new Error("כלי צריך לכלול בין שלב אחד ל-25 שלבים.");
  const params = (Array.isArray(input?.parameters) ? input.parameters : []).slice(0, 12).map((p: any): ToolParam => ({
    name: String(p?.name || "").replace(/[^\w]/g, ""), type: ["number", "boolean", "array"].includes(p?.type) ? p.type : "string", description: String(p?.description || ""), required: !!p?.required,
  })).filter((p: ToolParam) => p.name && p.name !== "steps" && p.name !== "item");
  return { name, title: String(input?.title || name).slice(0, 60), description: String(input?.description || "").slice(0, 400), params, steps, createdAt: Date.now() };
}

function toAgentTool(tool: CustomTool): AgentTool {
  const properties: Record<string, Schema> = Object.fromEntries(tool.params.map((p) => [p.name, { type: p.type, description: p.description, ...(p.type === "array" ? { items: { type: "string" as const } } : {}) }]));
  return {
    name: tool.name, label: tool.title, description: `כלי שבנית: ${tool.description}`,
    ...(tool.params.length ? { parameters: { type: "object" as const, properties, required: tool.params.filter((p) => p.required).map((p) => p.name) } } : {}),
    run: async (args, ctx) => {
      if (ctx.depth >= 4) throw new Error("יותר מדי כלים שקוראים זה לזה.");
      const scope: Scope = { params: args ?? {}, steps: [] };
      for (const step of tool.steps) {
        const items = step.for_each ? fill(step.for_each, scope) : [undefined];
        if (!Array.isArray(items)) throw new Error(`for_each בשלב ${step.tool} אינו רשימה.`);
        const results: unknown[] = [];
        for (const item of items.slice(0, 60)) {
          if (ctx.signal.aborted) throw new Error("הפעולה בוטלה.");
          ctx.progress(allTools().find((t) => t.name === step.tool)?.label ?? step.tool);
          results.push(await runTool(allTools(), step.tool, fill(step.args, { ...scope, item }), { ...ctx, depth: ctx.depth + 1 }));
        }
        scope.steps.push(step.for_each ? results : results[0]);
      }
      return { completed_steps: tool.steps.length, results: scope.steps };
    },
  };
}

const manageTools: AgentTool[] = [
  {
    name: "create_tool", label: "בונה כלי חדש לעצמו",
    description: 'בונה כלי קבוע חדש מרצף של כלים קיימים, ושומר אותו גם לשיחות הבאות. בנה כלי כשהמשתמש מבקש, או כשרצף חוזר על עצמו. ב-args_json אפשר להשתמש ב-"{{param}}", בתוצאה של שלב קודם "{{steps.0.clip_id}}", וב-"{{item}}" כשיש for_each.',
    parameters: {
      type: "object", required: ["name", "title", "description", "steps"],
      properties: {
        name: { type: "string", description: "שם באנגלית, snake_case" }, title: { type: "string", description: "שם קצר בעברית" }, description: { type: "string", description: "מה הכלי עושה ומתי להשתמש בו" },
        parameters: { type: "array", items: { type: "object", required: ["name", "type"], properties: { name: { type: "string" }, type: { type: "string", enum: ["string", "number", "boolean", "array"] }, description: { type: "string" }, required: { type: "boolean" } } } },
        steps: { type: "array", items: { type: "object", required: ["tool", "args_json"], properties: { tool: { type: "string", description: "שם כלי קיים" }, args_json: { type: "string", description: "הארגומנטים כמחרוזת JSON" }, for_each: { type: "string", description: 'לולאה על רשימה, למשל "{{texts}}"' } } } },
      },
    },
    run: (args) => { const tool = validateTool(args, allTools().map((t) => t.name)); store([...saved.filter((t) => t.name !== tool.name), tool]); return { created: tool.name, title: tool.title, steps: tool.steps.length, note: "הכלי זמין לקריאה כבר עכשיו." }; },
  },
  { name: "delete_tool", label: "מוחק כלי שבנה", description: "מוחק כלי שבנית.", parameters: { type: "object", required: ["name"], properties: { name: { type: "string" } } }, run: ({ name }) => { if (!saved.some((t) => t.name === name)) throw new Error("הכלי לא נמצא."); deleteCustomTool(name); return { deleted: name }; } },
];
export const allTools = (): AgentTool[] => [...builtInTools, ...manageTools, ...saved.map(toAgentTool)];
