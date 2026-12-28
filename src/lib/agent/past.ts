import { listProjects } from "../studio/store";
import type { Project } from "../studio/types";
import type { AgentHost } from "./types";
import type { Chat } from "./chatDb";

const KIND: Record<string, string> = { narration: "קריינויות", podcast: "פודקאסטים", music: "קטעי מוזיקה", mix: "מיקסים" };
const day = (time: number) => new Date(time).toLocaleDateString("he-IL");
function top(values: string[], count = 3): string[] {
  const tally = new Map<string, number>();
  for (const v of values) if (v) tally.set(v, (tally.get(v) ?? 0) + 1);
  return [...tally].sort((a, b) => b[1] - a[1]).slice(0, count).map(([v, n]) => `${v} (${n})`);
}

let projects: Project[] = [];
export const refreshPast = async () => { projects = await listProjects().catch(() => []); };

/** תמצית הפעילות באתר, מחושבת בכל פנייה מתוך הנתונים שבדפדפן. */
export function pastSummary(host: Pick<AgentHost, "tracks" | "voices" | "allStyles">, chats: Chat[]): string {
  const { tracks } = host, lines: string[] = [];
  if (tracks.length) {
    const counts = Object.entries(KIND).map(([kind, label]) => [tracks.filter((t) => t.kind === kind).length, label] as const).filter(([n]) => n), spoken = tracks.filter((t) => t.kind === "narration");
    lines.push(`בספרייה: ${counts.map(([n, label]) => `${n} ${label}`).join(", ")}.`);
    if (spoken.length) lines.push(`קולות נפוצים: ${top(spoken.map((t) => t.voice)).join(", ")}. סגנונות נפוצים: ${top(spoken.map((t) => t.style)).join(", ")}.`);
    lines.push(`אחרונים: ${[...tracks].sort((a, b) => b.createdAt - a.createdAt).slice(0, 6).map((t) => `"${t.title.slice(0, 60)}" (${day(t.createdAt)})`).join(", ")}.`);
  } else lines.push("עדיין אין הקלטות בספרייה.");
  if (projects.length) lines.push(`פרויקטים באולפן: ${projects.slice(0, 8).map((p) => `"${p.name.slice(0, 50)}"`).join(", ")}.`);
  if (chats.length) lines.push(`שיחות קודמות: ${chats.slice(0, 10).map((c) => `"${c.title}" (${day(c.updatedAt)})`).join(", ")}.`);
  return lines.join("\n");
}

export async function recallPast(host: AgentHost, chats: Chat[], query: string) {
  await refreshPast();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean), score = (text: string) => { const t = text.toLowerCase(); return words.filter((w) => t.includes(w)).length; };
  const pick = <T,>(items: T[], text: (item: T) => string, time: (item: T) => number, count: number) => items.map((item) => ({ item, points: words.length ? score(text(item)) : 1 })).filter((x) => x.points).sort((a, b) => b.points - a.points || time(b.item) - time(a.item)).slice(0, count).map((x) => x.item);
  return {
    chats: pick(chats, (c) => `${c.title} ${c.messages.map((m) => m.text).join(" ")}`, (c) => c.updatedAt, 5).map((c) => {
      const relevant = words.length ? c.messages.filter((m) => score(m.text)) : c.messages;
      return { id: c.id.slice(0, 8), title: c.title, date: day(c.updatedAt), messages: relevant.filter((m) => m.text).slice(0, 6).map((m) => `${m.role === "user" ? "משתמש" : "סוכן"}: ${m.text.slice(0, 400)}`) };
    }),
    recordings: pick(host.tracks, (t) => `${t.title} ${t.sourceText ?? ""}`, (t) => t.createdAt, 8).map((t) => ({ id: t.id.slice(0, 8), title: t.title, kind: t.kind, date: day(t.createdAt), voice: t.voice, style: t.style, text: t.sourceText?.slice(0, 500) })),
    projects: pick(projects, (p) => p.name, (p) => p.updatedAt, 8).map((p) => ({ name: p.name, date: day(p.updatedAt) })),
  };
}
