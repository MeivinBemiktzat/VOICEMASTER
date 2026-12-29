/** ההתנהגות של דמות המיקרופון: מה היא יודעת לעשות, ואיך היא נופלת. */
export type Act = "celebrate" | "wave" | "nod" | "giggle" | "bow" | "worry" | "dizzy" | "land" | "sing" | "look" | "stretch" | "music" | "read" | "tea" | "yawn" | "hum";
/** משך כל פעולה, תואם לאנימציות ב-mascot.css. */
export const ACT_MS: Record<Act, number> = { celebrate: 3200, wave: 2800, nod: 1700, giggle: 1800, bow: 2400, worry: 3600, dizzy: 3200, land: 900, sing: 7000, look: 4800, stretch: 3600, music: 7200, read: 7000, tea: 6400, yawn: 3200, hum: 5000 };
/** הפתעות אקראיות. weight: כמה היא נפוצה. */
export const SHOWS: Array<{ act: Act; weight: number }> = [{ act: "look", weight: 5 }, { act: "sing", weight: 4 }, { act: "hum", weight: 3 }, { act: "stretch", weight: 2 }, { act: "music", weight: 2 }, { act: "read", weight: 2 }, { act: "yawn", weight: 1 }, { act: "tea", weight: 1 }];
/** בוחר הפתעה שלא הופיעה בפעמים האחרונות. */
export function nextShow(recent: Act[], random = Math.random()): Act {
  const free = SHOWS.filter((s) => !recent.includes(s.act)), total = free.reduce((n, s) => n + s.weight, 0);
  let left = random * total;
  for (const s of free) { left -= s.weight; if (left < 0) return s.act; }
  return free[free.length - 1].act;
}

/** מהירות הירידה עם המצנח, בפיקסלים לשנייה: נפתחת בהדרגה, קבועה בדרך, ומאטה לפני הנחיתה. */
export function fallSpeed(left: number, height: number, time: number): number {
  const cruise = Math.max(70, height / 4);
  return Math.min(cruise * Math.min(1, 0.25 + time * 1.1), Math.max(16, left * 2.2));
}
/** ratio: כמה מהגובה נשאר. x: איזה חלק מההסטה לצדדים נשאר. sway: נדנוד בין 1- ל-1, שנעלם לקראת הנחיתה. */
export function fallHeight(ratio: number, time: number): { x: number; sway: number } {
  const r = Math.min(1, Math.max(0, ratio));
  return { x: r * r * (3 - 2 * r), sway: Math.sin(time * 2.1) * Math.min(1, r * 3) * Math.min(1, time) };
}
