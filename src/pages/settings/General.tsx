import { useState } from "react";
import { Link } from "react-router-dom";
import { Volume2 } from "lucide-react";
import { useDarkMode } from "../../hooks/useDarkMode";
import { ACCENTS, useAppStore } from "../../lib/AppStore";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { GoogleButton } from "../../components/Google";
import { desktopAllowed, desktopSupported, disableDesktop, enableDesktop, NOTICE_TYPES, playNotice, setPrefs, useNotices } from "../../lib/notify";
import AccountForms from "../../components/AccountForms";
import { MascotSettings, Section, Toggle } from "./parts";

export function AppearanceSettings() {
  const store = useAppStore(), { isDark, toggle } = useDarkMode();
  return (
    <>
    <Section guide="settings.look">
      <div className="space-y-5">
        <div><span className="label">מצב תצוגה</span><div className="segmented" role="group" aria-label="מצב תצוגה"><button aria-pressed={isDark} onClick={() => !isDark && toggle()}>כהה</button><button aria-pressed={!isDark} onClick={() => isDark && toggle()}>בהיר</button></div></div>
        <div><span className="label">צבע הדגשה</span><div className="segmented flex-wrap" role="group" aria-label="צבע הדגשה" data-guide="settings.accent">{[...ACCENTS, { name: "custom", label: "אישי", color: `hsl(${store.accentHue} 65% 55%)` }].map((a) => <button key={a.name} aria-pressed={store.accent === a.name} onClick={() => store.setAccent(a.name)} className="flex items-center gap-1.5"><span className="size-3 rounded-full" style={{ background: a.color }} />{a.label}</button>)}</div></div>
        <div className="grid gap-5 sm:grid-cols-2">
          {store.accent === "custom" && <label className="block"><span className="label">גוון אישי</span><input type="range" min={0} max={360} value={store.accentHue} onChange={(e) => store.setAccentHue(+e.target.value)} className="hue-range w-full" /></label>}
          <label className="block" data-guide="settings.backdrop"><span className="label">נראות תמונת הרקע: {store.backdrop}%</span><input type="range" min={0} max={100} step={5} value={store.backdrop} onChange={(e) => store.setBackdrop(+e.target.value)} className="w-full" /></label>
          <label className="block"><span className="label">גודל הטקסט: {store.textSize}%</span><input type="range" min={85} max={160} step={5} value={store.textSize} onChange={(e) => store.setTextSize(+e.target.value)} className="w-full" /></label>
        </div>
        <Toggle label="מרווחים קומפקטיים" hint="יותר תוכן על המסך" checked={store.compact} onChange={store.setCompact} />
      </div>
    </Section>
    <MascotSettings />
    </>
  );
}

export function NotificationSettings() {
  const { prefs } = useNotices(), { user } = useAuth(), toast = useToast(), [busy, setBusy] = useState(false), supported = desktopSupported(), blocked = supported && Notification.permission === "denied";
  const desktop = async (on: boolean) => {
    setBusy(true);
    try {
      if (!on) await disableDesktop();
      else { const { closedToo } = await enableDesktop(!!user); toast(closedToo ? "ההתראות הופעלו, גם כשהאתר סגור" : user ? "ההתראות הופעלו כל עוד האתר פתוח" : "ההתראות הופעלו כל עוד האתר פתוח. התחברו כדי לקבל אותן גם כשהוא סגור", "success"); }
    } catch (error) { toast(error instanceof Error ? error.message : "לא ניתן להפעיל התראות"); } finally { setBusy(false); }
  };
  return (
    <>
      <Section title="צליל" guide="settings.notify">
        <Toggle label="צליל בהתראה" hint="צליל קצר ושונה לכל סוג של התראה" checked={prefs.sound} onChange={(sound) => setPrefs({ sound })} />
        <div className="flex items-end gap-3"><label className="block flex-1"><span className="label">עוצמה: {prefs.volume}%</span><input type="range" min={10} max={100} step={5} disabled={!prefs.sound} value={prefs.volume} onChange={(e) => setPrefs({ volume: +e.target.value })} className="w-full" /></label><button className="btn btn-quiet" disabled={!prefs.sound} onClick={() => void playNotice("speech")}><Volume2 size={16} />השמעה</button></div>
      </Section>
      <Section title="על מה להודיע"><div className="-my-3 divide-y divide-line">{NOTICE_TYPES.map((t) => <Toggle key={t.value} label={t.label} hint={t.hint} checked={prefs.types[t.value]} onChange={(v) => setPrefs({ types: { ...prefs.types, [t.value]: v } })} />)}</div></Section>
      <Section title="התראות שולחניות" text="הודעה של מערכת ההפעלה, כשאתם בחלון אחר. הודעות מהניהול ועדכונים מגיעים למשתמשים מחוברים גם כשהאתר סגור.">
        <Toggle label="הפעלת התראות שולחניות" disabled={busy || !supported || blocked} checked={prefs.desktop && desktopAllowed()} onChange={(v) => void desktop(v)} />
        {!supported && <p className="text-sm text-mute">הדפדפן הזה אינו תומך בהתראות. באייפון ובאייפד צריך להוסיף קודם את האתר למסך הבית.</p>}
        {blocked && <p className="text-sm text-danger">ההתראות חסומות בדפדפן. אפשר לאשר אותן דרך הסמל שליד כתובת האתר, ואז לרענן.</p>}
      </Section>
    </>
  );
}

export function AccountSettings() {
  const { user, uploadAvatar } = useAuth(), toast = useToast(), [busy, setBusy] = useState(false);
  return (
    <>
    <Section guide="settings.account">
      {user ? (
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand text-xl font-bold text-onbrand">{user.avatarUrl ? <img src={user.avatarUrl} alt="תמונת הפרופיל" className="size-full object-cover" /> : user.username.slice(0, 1)}</span>
          <span className="min-w-0 flex-1"><b className="block truncate text-ink">{user.username}</b>{user.google && <span className="text-xs text-mute">מחובר ל-Google</span>}</span>
          {!user.google && <GoogleButton purpose="link" label="חיבור ל-Google" />}
          <label className={`btn btn-outline cursor-pointer ${busy ? "opacity-50" : ""}`}>{busy ? "מעלה" : "החלפת תמונה"}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={async (e) => {
            const file = e.target.files?.[0]; e.target.value = "";
            if (!file) return;
            setBusy(true);
            try { await uploadAvatar(file); toast("התמונה עודכנה", "success"); } catch (err) { toast(err instanceof Error ? err.message : "לא ניתן לעדכן תמונה"); } finally { setBusy(false); }
          }} /></label>
        </div>
      ) : <p className="text-sm leading-6 text-mute">אינכם מחוברים. <Link to="/login" state={{ from: "/settings/account" }} className="font-bold text-brand underline">התחברות או הרשמה</Link></p>}
    </Section>
    {user && <AccountForms />}
    </>
  );
}
