import { Fragment, type ReactNode } from "react";
import { listDirections } from "../lib/audio/directions";

/** טקסט שבו הנחיות קוליות בסוגריים מרובעים מודגשות, כולל הסוגריים. */
export default function Directed({ text }: { text: string }) {
  const found = listDirections(text);
  if (!found.length) return <>{text}</>;
  const out: ReactNode[] = []; let at = 0;
  for (const d of found) { out.push(<Fragment key={at + "t"}>{text.slice(at, d.start)}</Fragment>, <span key={d.start} className="direction">{text.slice(d.start, d.end)}</span>); at = d.end; }
  return <>{out}{text.slice(at)}</>;
}
