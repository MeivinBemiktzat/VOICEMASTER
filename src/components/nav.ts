import { AudioLines, Bell, BookHeart, BookOpen, Captions, Disc3, Info, LayoutGrid, Library, Mail, Mic, Music, Phone, Podcast, SlidersHorizontal, WandSparkles, type LucideIcon } from "lucide-react";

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
  { to: "/story", label: "סיפורים", icon: BookHeart },
  { to: "/voices", label: "עיצוב קולות", icon: WandSparkles },
  { to: "/mix", label: "קריינות על מוזיקה", icon: SlidersHorizontal },
  { to: "/cover", label: "MP3 עם עטיפה", icon: Disc3 },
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
