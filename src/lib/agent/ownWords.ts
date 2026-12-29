const flat = (text: string) => text.replace(/\s+/g, " ").trim();

/** מאתר את הטקסט בהודעות שהמשתמש כתב בשיחה הזו, ומחזיר אותו בדיוק כפי שנכתב. null: המשתמש לא כתב אותו. */
export function ownWords(quote: string, written: string[]): string | null {
  const wanted = flat(quote);
  if (!wanted) return null;
  for (const text of [...written].reverse()) {
    // מיפוי מהטקסט המכווץ למקור, כדי לשלוח את השורות והרווחים שהמשתמש כתב.
    let packed = ""; const at: number[] = [];
    for (let i = 0; i < text.length; i++) { const space = /\s/.test(text[i]); if (space && (!packed || packed.endsWith(" "))) continue; packed += space ? " " : text[i]; at.push(i); }
    const from = packed.indexOf(wanted);
    if (from >= 0) return text.slice(at[from], at[from + wanted.length - 1] + 1);
  }
  return null;
}
