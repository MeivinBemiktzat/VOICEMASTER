import { Link, NavLink, useParams } from "react-router-dom";
import { Accessibility, Bell, BookOpen, ChartNoAxesColumn, ChevronLeft, CirclePlay, Cpu, KeyRound, Palette, UserRound, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { PageHeader } from "../components/ui";
import KeysSettings from "./settings/Keys";
import ModelsSettings from "./settings/Models";
import { AccountSettings, AppearanceSettings, NotificationSettings } from "./settings/General";
import AccessibilitySettings from "./settings/Accessibility";
import PlaybackSettings from "./settings/Playback";
import UsageSettings from "./settings/Usage";

const CATEGORIES: Array<{ id: string; label: string; text: string; icon: LucideIcon; page: ComponentType }> = [
  { id: "keys", label: "מפתחות API", text: "Gemini, ElevenLabs ו-Groq", icon: KeyRound, page: KeysSettings },
  { id: "models", label: "מודלים וקול", text: "מודל הקריינות, מודל השפה והתמלול", icon: Cpu, page: ModelsSettings },
  { id: "playback", label: "השמעה", text: "השמעה אוטומטית וכתוביות", icon: CirclePlay, page: PlaybackSettings },
  { id: "appearance", label: "מראה", text: "כהה או בהיר, צבע ותמונת הרקע", icon: Palette, page: AppearanceSettings },
  { id: "accessibility", label: "נגישות", text: "ניגודיות, גודל טקסט, תנועה ועוד", icon: Accessibility, page: AccessibilitySettings },
  { id: "notifications", label: "התראות", text: "צלילים והתראות שולחניות", icon: Bell, page: NotificationSettings },
  { id: "usage", label: "שימוש וחיסכון", text: "מכסות, עלויות ושימוש חוזר", icon: ChartNoAxesColumn, page: UsageSettings },
  { id: "account", label: "חשבון", text: "פרטים אישיים, סיסמה וחיבור ל-Google", icon: UserRound, page: AccountSettings },
];

export default function Settings() {
  const { category } = useParams(), current = CATEGORIES.find((c) => c.id === category);
  if (!current) return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="הגדרות" />
      <nav aria-label="קטגוריות ההגדרות" className="grid gap-3 sm:grid-cols-2">
        {[...CATEGORIES.map((c) => ({ ...c, to: `/settings/${c.id}` })), { id: "guide", label: "מדריך למפתחות", text: "איך מוציאים מפתח אצל כל ספק", icon: BookOpen, to: "/guide/keys" }].map(({ id, label, text, icon: Icon, to }) => (
          <Link key={id} to={to} className="glass flex items-center gap-4 rounded-xl p-4 transition-colors hover:!border-brand"><Icon size={22} className="shrink-0 text-brand" /><span className="min-w-0 flex-1"><b className="block text-ink">{label}</b><span className="text-sm text-mute">{text}</span></span><ChevronLeft size={18} className="text-mute" /></Link>
        ))}
      </nav>
    </div>
  );
  const Page = current.page;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <nav aria-label="קטגוריות ההגדרות" className="scroll-thin -mx-4 flex gap-1 overflow-x-auto px-4 lg:sticky lg:top-9 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
        {CATEGORIES.map(({ id, label, icon: Icon }) => <NavLink key={id} to={`/settings/${id}`} className={({ isActive }) => `flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-bold transition-colors ${isActive ? "bg-brand/15 text-brand" : "text-mute hover:bg-soft hover:text-ink"}`}><Icon size={17} />{label}</NavLink>)}
      </nav>
      <div className="min-w-0 max-w-3xl"><PageHeader title={current.label} text={current.text} /><div className="space-y-5"><Page /></div></div>
    </div>
  );
}
