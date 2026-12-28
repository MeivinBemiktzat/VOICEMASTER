/** עיצוב טקסט בסיסי לעדכונים. הקלט עובר escape מלא לפני כל המרה, וקישורים מוגבלים ל-http ו-mailto. */
export function formatText(text: string): string {
  const inline = (line: string) => line
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer nofollow">$1</a>')
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/__(.+?)__/g, "<u>$1</u>").replace(/\*(.+?)\*/g, "<em>$1</em>");
  const escaped = String(text || "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  const out: string[] = [];
  let list = false;
  for (const line of escaped.split("\n")) {
    const item = /^\s*- (.*)$/.exec(line), quote = /^&gt; ?(.*)$/.exec(line);
    if (item) { out.push(`${list ? "" : "<ul>"}<li>${inline(item[1])}</li>`); list = true; continue; }
    if (list) { out.push("</ul>"); list = false; }
    out.push(quote ? `<blockquote>${inline(quote[1])}</blockquote>` : `${inline(line)}<br />`);
  }
  if (list) out.push("</ul>");
  return out.join("").replace(/<br \/>$/, "");
}
