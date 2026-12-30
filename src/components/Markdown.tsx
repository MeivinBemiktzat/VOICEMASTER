import { Children, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";
import Directed from "./Directed";

const directed = (children: ReactNode) => Children.map(children, (c) => (typeof c === "string" ? <Directed text={c} /> : c));
/** רק קישורים רגילים. javascript:, data: וכדומה נשארים טקסט. */
export function safeHref(href = ""): string | null {
  if (/^\/(?![/\\])/.test(href)) return href;
  try { const url = new URL(href); return ["https:", "http:", "mailto:", "tel:"].includes(url.protocol) ? url.href : null; } catch { return null; }
}
function Code({ children }: { children?: ReactNode }) {
  const box = useRef<HTMLPreElement>(null), [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(box.current?.innerText.trimEnd() ?? ""); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* ההעתקה חסומה בדפדפן */ } };
  return <div className="relative"><button type="button" className="btn-icon absolute end-1.5 top-1.5 !size-8 bg-surface" onClick={() => void copy()} title="העתקה" aria-label="העתקת הקוד">{done ? <Check size={14} className="text-ok" /> : <Copy size={14} />}</button><pre ref={box} dir="auto" className="scroll-thin overflow-x-auto rounded-xl border border-line bg-soft/80 p-3.5 pe-12 text-[13px] leading-6">{children}</pre></div>;
}
const heading = (level: number) => function Heading({ children }: { children?: ReactNode }) { return <p role="heading" aria-level={Math.min(6, level + 2)} dir="auto" className={level === 1 ? "font-display text-xl" : level === 2 ? "text-lg font-bold" : "font-bold"}>{directed(children)}</p>; };
const components: Components = {
  h1: heading(1), h2: heading(2), h3: heading(3), h4: heading(4), h5: heading(5), h6: heading(6),
  p: ({ children }) => <p dir="auto">{directed(children)}</p>, li: ({ children, className }) => <li dir="auto" className={className}>{directed(children)}</li>,
  strong: ({ children }) => <strong>{directed(children)}</strong>, em: ({ children }) => <em>{directed(children)}</em>,
  a: ({ href, children }) => { const to = safeHref(href); return !to ? <>{children}</> : to.startsWith("/") ? <Link to={to}>{children}</Link> : <a href={to} target="_blank" rel="noopener noreferrer nofollow">{children}</a>; },
  // תמונה חיצונית לא נטענת לבד, כדי שתוכן זר לא יוכל לעקוב אחר הקורא.
  img: ({ alt, src }) => { const to = safeHref(typeof src === "string" ? src : ""); return to ? <a href={to} target="_blank" rel="noopener noreferrer nofollow">{alt || "קישור לתמונה"}</a> : <>{alt}</>; },
  pre: Code,
  code: ({ children, className }: ComponentPropsWithoutRef<"code">) => <code dir="auto" className={className}>{children}</code>,
  table: ({ children }) => <div className="scroll-thin overflow-x-auto rounded-xl border border-line"><table>{children}</table></div>,
  th: ({ children }) => <th dir="auto" scope="col">{directed(children)}</th>, td: ({ children }) => <td dir="auto">{directed(children)}</td>,
  input: (props) => <input {...props} aria-label={props.checked ? "בוצע" : "לא בוצע"} className="me-2 size-4 accent-brand align-middle" />,
};
/** תצוגת Markdown בטוחה: HTML גולמי אינו מוצג, וקישורים מסוננים. */
export default function Markdown({ text }: { text: string }) {
  return <div className="markdown break-words text-[15px] leading-7 text-ink"><ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }]]} skipHtml={false} urlTransform={(url) => url} components={components}>{text}</ReactMarkdown></div>;
}
/** הטקסט בלי סימוני עיצוב, להקראה ולהעתקה. */
export const plainMarkdown = (text: string) => text.replace(/```[^\n]*\n?/g, "").replace(/^\s{0,3}#{1,6}\s+/gm, "").replace(/(\*\*|__)(.+?)\1/g, "$2").replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,!?]|$)/g, "$1$2").replace(/`([^`\n]+)`/g, "$1").replace(/!?\[([^\]]+)\]\([^)\s]+\)/g, "$1").replace(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*\|?\s*$/gm, "").replace(/^\|(.+)\|\s*$/gm, (_m, row: string) => row.split("|").map((c) => c.trim()).join(", ")).replace(/^(\s*)[*+-]\s+/gm, "$1- ").replace(/\n{3,}/g, "\n\n").trim();
