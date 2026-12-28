import { useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import FixedMenu from "./FixedMenu";

export type MenuEntry = "line" | { label: string; keys?: string; checked?: boolean; disabled?: boolean; danger?: boolean; run: () => unknown } | { title: string } | { node: ReactNode };
/** שורת תפריטים קלאסית. כשתפריט אחד פתוח, מעבר עם העכבר פותח את השכן. */
export default function MenuBar({ menus }: { menus: Array<{ id: string; label: string; entries: MenuEntry[]; onOpen?: () => void }> }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <nav className="flex shrink-0" aria-label="תפריטי האולפן" data-guide="studio.menus">
      {menus.map((m) => (
        <FixedMenu key={m.id} className="w-64" active={{ open: open === m.id, set: (o) => { if (o) m.onOpen?.(); setOpen((now) => (o ? m.id : now === m.id ? null : now)); } }}
          button={(p) => <button {...p} data-guide={`studio.menu.${m.id}`} onPointerEnter={() => { if (open && open !== m.id) { m.onOpen?.(); setOpen(m.id); } }} className={`rounded-md px-2.5 py-1.5 text-[13px] font-medium ${open === m.id ? "bg-soft text-ink" : "text-ink/85 hover:bg-soft hover:text-ink"}`}>{m.label}</button>}>
          {m.entries.map((e, i) => e === "line" ? <div key={i} className="my-1 border-t border-line" /> : "title" in e ? <p key={i} className="px-3 pb-1 pt-2 text-xs font-bold text-mute">{e.title}</p> : "node" in e ? <div key={i}>{e.node}</div> : (
            <button key={i} className={`menu-item !py-1.5 ${e.danger ? "!text-danger" : ""}`} disabled={e.disabled} aria-pressed={e.checked} onClick={() => void e.run()}><span className="w-4 shrink-0">{e.checked && <Check size={15} className="text-brand" />}</span><span className="flex-1">{e.label}</span>{e.keys && <kbd dir="ltr" className="font-body text-[11px] text-mute">{e.keys}</kbd>}</button>
          ))}
        </FixedMenu>
      ))}
    </nav>
  );
}
