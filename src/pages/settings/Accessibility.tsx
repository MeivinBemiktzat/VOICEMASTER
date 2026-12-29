import { useAppStore } from "../../lib/AppStore";
import { resetA11y, setA11y, useA11y } from "../../lib/a11y";
import { Choice, Section, Toggle } from "./parts";

export default function AccessibilitySettings() {
  const a = useA11y(), { textSize, setTextSize } = useAppStore();
  return (
    <>
      <Section title="קריאה" guide="settings.a11y">
        <label className="block"><span className="label">גודל הטקסט: {textSize}%</span><input type="range" min={85} max={160} step={5} value={textSize} onChange={(e) => setTextSize(+e.target.value)} className="w-full" /></label>
        <div className="mt-2 divide-y divide-line">
          <Choice label="גופן" value={a.font} onChange={(font) => setA11y({ font })} options={[{ value: "site", label: "של האתר" }, { value: "readable", label: "קריא ופשוט" }]} />
          <Choice label="מרווח בין שורות" value={a.lineHeight} onChange={(lineHeight) => setA11y({ lineHeight })} options={[{ value: 0, label: "רגיל" }, { value: 1, label: "גדול" }, { value: 2, label: "גדול מאוד" }]} />
          <Choice label="מרווח בין אותיות" value={a.letterSpacing} onChange={(letterSpacing) => setA11y({ letterSpacing })} options={[{ value: 0, label: "רגיל" }, { value: 1, label: "גדול" }, { value: 2, label: "גדול מאוד" }]} />
          <Toggle label="סרגל קריאה" hint="פס שעוקב אחרי העכבר או המגע ומדגיש את השורה" checked={a.ruler} onChange={(ruler) => setA11y({ ruler })} />
        </div>
      </Section>
      <Section title="צבע וניגודיות"><div className="-my-3 divide-y divide-line">
        <Choice label="ניגודיות" value={a.contrast} onChange={(contrast) => setA11y({ contrast })} options={[{ value: "normal", label: "רגילה" }, { value: "high", label: "גבוהה" }]} />
        <Choice label="צבעים" value={a.colors} onChange={(colors) => setA11y({ colors })} options={[{ value: "normal", label: "רגילים" }, { value: "soft", label: "עדינים" }, { value: "gray", label: "גווני אפור" }]} />
        <Toggle label="הדגשת קישורים" hint="קו תחתון לכל קישור" checked={a.links} onChange={(links) => setA11y({ links })} />
        <Toggle label="הדגשת כותרות" checked={a.headings} onChange={(headings) => setA11y({ headings })} />
      </div></Section>
      <Section title="ניווט ותנועה"><div className="-my-3 divide-y divide-line">
        <Toggle label="הדגשת המיקום במקלדת" hint="מסגרת עבה סביב הרכיב שנבחר עם מקש Tab" checked={a.focus} onChange={(focus) => setA11y({ focus })} />
        <Toggle label="כפתורים גדולים" hint="שטח לחיצה של 44 פיקסלים לפחות" checked={a.targets} onChange={(targets) => setA11y({ targets })} />
        <Toggle label="סמן עכבר גדול" checked={a.cursor} onChange={(cursor) => setA11y({ cursor })} />
        <Toggle label="עצירת אנימציות" hint="גם כשמערכת ההפעלה לא מבקשת זאת" checked={a.motion === "reduce"} onChange={(v) => setA11y({ motion: v ? "reduce" : "system" })} />
        <Toggle label="דמות המיקרופון בצ'אט" checked={a.mascot} onChange={(mascot) => setA11y({ mascot })} />
      </div></Section>
      <div className="flex flex-wrap items-center gap-4"><button className="btn btn-outline" onClick={() => { resetA11y(); setTextSize(100); }}>איפוס הגדרות הנגישות</button><p className="min-w-0 flex-1 basis-64 text-xs leading-5 text-mute">בכל האתר אפשר לנווט במקלדת: Tab לרכיב הבא, Enter להפעלה, Escape לסגירה, ו-Ctrl+J לפתיחת הסוכן.</p></div>
    </>
  );
}
