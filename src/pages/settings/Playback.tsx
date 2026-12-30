import { setWorkPrefs, usePrefs } from "../../lib/prefs";
import { Section, Toggle } from "./parts";

export default function PlaybackSettings() {
  const p = usePrefs();
  return (
    <Section title="השמעה" guide="settings.playback"><div className="-my-3 divide-y divide-line">
      <Toggle label="השמעה אוטומטית" hint="כל קריינות, פודקאסט, סיפור, מוזיקה או מיקס מתנגנים מיד כשהם מוכנים, אם הנגן שלהם מוצג על המסך" checked={p.autoplay} onChange={(autoplay) => setWorkPrefs({ autoplay })} />
      <Toggle label="כתוביות בזמן ההשמעה" hint="המילה הנשמעת מודגשת בטקסט. התזמון מחושב מתוך ההקלטה, כי ספקי הקולות אינם מוסרים אותו, ולכן ייתכנו סטיות קלות" checked={p.captions} onChange={(captions) => setWorkPrefs({ captions })} />
    </div></Section>
  );
}
