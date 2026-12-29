/** חלוקת טקסט לקריינות והערכת משך סביר, כדי לזהות אודיו קטוע. */
import { stripDirections } from "./directions";

/** מספר התווים המושמעים: אותיות וספרות, ללא ניקוד, פיסוק ותגי הגייה. */
export function spokenLength(text: string): number {
  const plain = stripDirections(text).replace(/<[^<>\n]{1,30}>/g, " ").replace(/[\u0591-\u05C7]/g, "");
  return (plain.match(/[\p{L}\p{N}]/gu) || []).length;
}

/** גבולות משך סבירים. גם קריין מהיר מאוד אינו עובר כ-24 אותיות בשנייה. */
export function expectedDuration(text: string): { min: number; max: number } {
  const letters = spokenLength(text);
  return { min: letters < 12 ? 0.15 : letters / 24, max: letters / 2.6 + 12 };
}

export function normalizeSpeechText(text: string): string {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/g, "")
    .replace(/[\u0000-\u0008\u000B-\u001F]/g, "")
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|[*•][ \t]+)/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitLong(sentence: string, max: number): string[] {
  const out: string[] = [];
  let rest = sentence.trim();
  while (spokenLength(rest) > max) {
    // מוצאים את המיקום שבו נגמרת המכסה, ואז חוזרים לסימן הפיסוק או לרווח האחרון.
    let letters = 0, limit = 0;
    for (; limit < rest.length && letters < max; limit++) if (/[\p{L}\p{N}]/u.test(rest[limit])) letters++;
    const head = rest.slice(0, limit);
    let cut = Math.max(head.lastIndexOf(", "), head.lastIndexOf("; "), head.lastIndexOf(": "), head.lastIndexOf(" – "), head.lastIndexOf(" - "));
    if (cut < limit * 0.4) cut = head.lastIndexOf(" ");
    if (cut < limit * 0.25) cut = limit - 1;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export interface SpeechChunk { text: string; gapAfter: number }

/** מחלק לפי פסקאות ומשפטים בלבד, כך שאף מילה אינה נחתכת או נעלמת. */
export function splitForSpeech(input: string, maxLetters: number): SpeechChunk[] {
  const chunks: SpeechChunk[] = [];
  const paragraphs = normalizeSpeechText(input).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  paragraphs.forEach((paragraph, index) => {
    const sentences = (paragraph.match(/[^.!?…\n]+(?:[.!?…]+["'”׳״)]*(?=\s|$)|[.!?…]+|\n|$)/g) || [paragraph])
      .flatMap((s) => splitLong(s, maxLetters));
    let current = "";
    for (const sentence of sentences) {
      if (!sentence) continue;
      const next = current ? `${current} ${sentence}` : sentence;
      if (current && spokenLength(next) > maxLetters) { chunks.push({ text: current, gapAfter: 0.22 }); current = sentence; }
      else current = next;
    }
    if (current) chunks.push({ text: current, gapAfter: 0.22 });
    if (chunks.length && index < paragraphs.length - 1) chunks[chunks.length - 1].gapAfter = 0.55;
  });
  // פסקאות קצרות מתאחדות, כדי לחסוך בקשות ולשמור על רצף טבעי.
  const merged: SpeechChunk[] = [];
  for (const chunk of chunks) {
    const last = merged[merged.length - 1];
    if (last && spokenLength(last.text) + spokenLength(chunk.text) <= maxLetters * 0.8) {
      last.text += (last.gapAfter > 0.3 ? "\n\n" : " ") + chunk.text;
      last.gapAfter = chunk.gapAfter;
    } else merged.push({ ...chunk });
  }
  return merged.filter((chunk) => spokenLength(chunk.text) > 0);
}

/** מחלק קטע שנכשל שוב ושוב לשני חלקים, על גבול משפט או מילה. */
export function halve(text: string): [string, string] | null {
  if (spokenLength(text) < 24) return null;
  const middle = text.length / 2;
  const nearest = (pattern: RegExp) => {
    let best = -1;
    for (const m of text.matchAll(pattern)) {
      const at = m.index! + m[0].length;
      if (best < 0 || Math.abs(at - middle) < Math.abs(best - middle)) best = at;
    }
    return best > text.length * 0.2 && best < text.length * 0.8 ? best : -1;
  };
  let cut = nearest(/[.!?…]\s+/g);
  if (cut < 0) cut = nearest(/[,;:]\s+/g);
  if (cut < 0) cut = nearest(/\s+/g);
  if (cut < 0) return null;
  return [text.slice(0, cut).trim(), text.slice(cut).trim()];
}

export interface DialogueTurn { speaker: string; text: string }

/** שורה ללא שם דובר ממשיכה את הדובר הקודם. נקודתיים שאינן אחרי שם דובר נשארות חלק מהטקסט. */
export function parseDialogue(script: string, names: [string, string]): DialogueTurn[] {
  const clean = (v: string) => v.replace(/[*_\[\]()"״]/g, "").trim();
  const turns: DialogueTurn[] = [];
  let speaker = names[0];
  for (const raw of normalizeSpeechText(script).split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const match = line.match(/^([^:：]{1,50})[:：]\s*(.*)$/);
    const found = match ? names.find((n) => clean(n) === clean(match[1])) : undefined;
    if (found) speaker = found;
    const text = (found ? match![2] : line).trim(), last = turns[turns.length - 1];
    // שורה שיש בה רק הנחיה, כמו [צוחק], נשמרת אצל הדובר הנוכחי.
    if (!spokenLength(text)) { if (!found && last && /[\[<]/.test(text)) last.text += ` ${text}`; continue; }
    if (!found && last) last.text += ` ${text}`;
    else turns.push({ speaker, text });
  }
  return turns;
}

const words = (text: string) => stripDirections(text).replace(/<[^<>\n]{1,30}>/g, " ").replace(/[\u0591-\u05C7'"׳״]/g, "").match(/[\p{L}]{2,}/gu) || [];

function similar(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 2) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] <= (Math.max(a.length, b.length) >= 5 ? 2 : 1);
}

/** האם המילים האחרונות של הטקסט נשמעות בסוף ההקלטה? null = אין מספיק מידע. */
export function endingMatches(text: string, transcript: string): boolean | null {
  const wanted = words(text).filter((w) => w.length >= 3).slice(-3);
  const heard = words(transcript).slice(-8);
  if (!wanted.length || !heard.length) return null;
  return wanted.filter((w) => heard.some((h) => similar(w, h))).length >= Math.ceil(wanted.length / 2);
}

/** האם המודל הקריא את הטקסט פעמיים? null = אין מספיק מידע. */
export function spokenTwice(text: string, transcript: string): boolean | null {
  const wanted = words(text), heard = words(transcript);
  if (wanted.length < 4 || !heard.length) return null;
  if (heard.length < wanted.length * 1.6) return false;
  const opening = wanted.slice(0, 4), hits: number[] = [];
  for (let i = 0; i + 4 <= heard.length; i++) if (opening.filter((w, k) => similar(w, heard[i + k])).length >= 3) { hits.push(i); i += 3; }
  const expected = wanted.reduce((n, _w, i) => n + (i + 4 <= wanted.length && opening.filter((o, k) => similar(o, wanted[i + k])).length >= 3 ? 1 : 0), 0);
  return hits.length > expected;
}
