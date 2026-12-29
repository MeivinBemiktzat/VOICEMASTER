import { AudioLines, Bell, BookOpen, Captions, Info, LayoutGrid, Library, Mail, Mic, Music, Phone, Podcast, type LucideIcon } from "lucide-react";

export interface Item { to: string; label: string; icon: LucideIcon }
export const WORK: Item[] = [
  { to: "/narration", label: "קריינות", icon: Mic },
  { to: "/podcast", label: "פודקאסט", icon: Podcast },
  { to: "/music", label: "מוזיקה", icon: Music },
  { to: "/editor", label: "אולפן", icon: AudioLines },
  { to: "/history", label: "ספרייה", icon: Library },
];
/** בנייד הכלים האלה בתפריט, כדי שהסרגל התחתון יישאר נוח ללחיצה. */
export const EXTRA: Item[] = [
  { to: "/tools", label: "תמלול וכלים", icon: Captions },
  { to: "/phone", label: "מערכת טלפונית", icon: Phone },
];
export const MORE: Item[] = [
  { to: "/services", label: "השירותים", icon: LayoutGrid },
  { to: "/guide/keys", label: "מדריך מפתחות", icon: BookOpen },
  { to: "/updates", label: "עדכונים", icon: Bell },
  { to: "/about", label: "אודות", icon: Info },
  { to: "/contact", label: "יצירת קשר", icon: Mail },
];
