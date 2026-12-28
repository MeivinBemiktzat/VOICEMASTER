import { barSeconds, type Project } from "./types";
import type { SnapMode, StudioView } from "./store";

const STEPS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
/** מרווח קווי הרשת בשניות, כך שבין קו לקו יהיו לפחות pixels פיקסלים. */
export function gridStep(project: Pick<Project, "bpm" | "beats">, ruler: StudioView["ruler"], zoom: number, pixels: number): number {
  if (ruler === "time") return STEPS.find((s) => s * zoom >= pixels) ?? 600;
  const beat = 60 / project.bpm, bar = barSeconds(project);
  return [beat / 4, beat / 2, beat, bar, bar * 2, bar * 4, bar * 8, bar * 16, bar * 32, bar * 64].find((s) => s * zoom >= pixels) ?? bar * 128;
}
export function snapStep(project: Pick<Project, "bpm" | "beats">, view: Pick<StudioView, "ruler" | "snapTo">, zoom: number): number {
  const beat = 60 / project.bpm;
  switch (view.snapTo) { case "bar": return barSeconds(project); case "beat": return beat; case "step": return beat / 4; case "second": return 1; default: return gridStep(project, view.ruler, zoom, 40); }
}
/** מיקום מוזיקלי: תיבה, פעימה ושש-עשרית, מתחילים מ-1. */
export function barsAt(time: number, project: Pick<Project, "bpm" | "beats">): string {
  const steps = Math.floor((time / (60 / project.bpm)) * 4 + 0.001), perBar = project.beats * 4;
  return `${Math.floor(steps / perBar) + 1}.${Math.floor((steps % perBar) / 4) + 1}.${(steps % 4) + 1}`;
}
export const SNAP_LABELS: Record<SnapMode, string> = { auto: "אוטומטית", bar: "תיבה", beat: "פעימה", step: "שש-עשרית", second: "שנייה" };
