/** קריאה והפעלה של מה שמוצג על המסך. משמש את הסוכן לכל מה שאין לו כלי ייעודי. */
const CONTROLS = 'button, a[href], input, textarea, select, summary, [role="slider"]';
const PRIVATE_PAGES = ["/admin", "/login", "/register"];
let counter = 0;

const visible = (el: Element) => { const r = el.getBoundingClientRect(), style = getComputedStyle(el); return r.width > 0 && r.height > 0 && style.visibility !== "hidden" && style.display !== "none"; };
const clean = (text: string | null | undefined, max = 90) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, max);
/** שדות של סיסמה ומפתחות: הסוכן לא קורא אותם, לא ממלא אותם ולא לוחץ לידם. */
const isSecret = (el: Element) => (el instanceof HTMLInputElement && (el.type === "password" || /password|one-time-code/.test(el.autocomplete))) || !!el.closest("[data-secret]");
function nameOf(el: HTMLElement): string {
  const labels = (el as HTMLInputElement).labels;
  return clean(el.getAttribute("aria-label") || (labels?.length ? labels[0].textContent : "") || (el.matches("input, textarea, select") ? el.getAttribute("placeholder") : el.textContent) || el.title || el.closest("label")?.textContent);
}
function assertAllowed(path: string) { if (PRIVATE_PAGES.includes(path)) throw new Error("בעמוד הזה יש מידע אישי או פרטי התחברות, ולכן אינני קורא או ממלא אותו. אפשר להדריך את המשתמש ב-show_guide או להסביר במילים."); }

export function readScreen(path: string, search = "") {
  assertAllowed(path);
  const roots = [...document.querySelectorAll<HTMLElement>("dialog[open]")], scope = roots.length ? roots : [...document.querySelectorAll<HTMLElement>("main, .menu")], query = search.trim();
  const controls = scope.flatMap((root) => [...root.querySelectorAll<HTMLElement>(CONTROLS)]).filter((el, i, all) => all.indexOf(el) === i && visible(el) && !isSecret(el) && !el.closest("[data-agent-panel]") && !el.hasAttribute("data-step"));
  const items = controls.map((el) => {
    el.dataset.agentRef ??= `e${++counter}`;
    const input = el as HTMLInputElement, kind = el.matches("select") ? "select" : el.matches("textarea") ? "text" : el.matches("input") ? input.type : el.matches("a") ? "link" : el.getAttribute("role") === "slider" ? "slider" : "button";
    return { ref: el.dataset.agentRef, kind, name: nameOf(el), ...(el.matches("select") ? { value: input.value, options: [...(el as unknown as HTMLSelectElement).options].slice(0, 40).map((o) => o.label) } : ["checkbox", "radio"].includes(input.type) ? { checked: input.checked } : el.matches("input, textarea") ? { value: clean(input.value, 200) } : {}), ...(input.disabled ? { disabled: true } : {}), ...(el.getAttribute("aria-pressed") ? { pressed: el.getAttribute("aria-pressed") === "true" } : {}) };
  }).filter((item) => item.name && (!query || JSON.stringify(item).includes(query)));
  return { page: path, headings: scope.flatMap((r) => [...r.querySelectorAll("h1, h2")]).filter(visible).map((h) => clean(h.textContent)).slice(0, 12), controls: items.slice(0, 140), ...(items.length > 140 ? { more: items.length - 140, note: "יש עוד רכיבים. חפש עם search." } : {}) };
}

export function findControl(ref: string, path: string): HTMLElement {
  assertAllowed(path);
  const el = document.querySelector<HTMLElement>(`[data-agent-ref="${CSS.escape(String(ref))}"]`);
  if (!el || !visible(el)) throw new Error("הרכיב כבר לא על המסך. קרא שוב ל-read_screen.");
  if (isSecret(el)) throw new Error("אינני נוגע בסיסמאות ובמפתחות. הדרך את המשתמש ב-show_guide.");
  return el;
}
const RISKY = /מחיק|מחק|למחוק|הסר[הת]|ניקוי|לנקות|התנתק|איפוס|שליחה|שלח|פרסום|פרסם|חסימ|הרשמה|מחליף|Google/;
/** תיאור של פעולה שאי אפשר לבטל או שיוצאת החוצה, כדי לבקש עליה אישור. null = אפשר לבצע. */
export function riskOf(el: HTMLElement, path: string): string | null {
  const name = nameOf(el);
  if (path === "/editor" && !el.closest("dialog, .menu")) return null;
  if (path === "/phone" && /שמירה|העלאה|יצירה|החזרת|ניתוק|אישור/.test(name)) return name;
  return RISKY.test(name) || /text-danger/.test(el.className) || (el.matches('button[type="submit"], form button:not([type])') && ["/contact", "/updates"].includes(path)) ? name || "פעולה" : null;
}

/** לוחץ, ומחזיר את השאלות שהאתר הציג במהלך הלחיצה. */
export function press(el: HTMLElement, approved: boolean, answer?: string): string | null {
  const { confirm, prompt } = window;
  let asked: string | null = null;
  window.confirm = (message) => { asked = String(message); return approved; };
  window.prompt = () => answer ?? null;
  try {
    el.scrollIntoView({ block: "nearest" });
    for (const type of ["pointerdown", "pointerup"]) el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: el.getBoundingClientRect().left + 2, clientY: el.getBoundingClientRect().top + 2 }));
    el.click();
  } finally { window.confirm = confirm; window.prompt = prompt; }
  return approved ? null : asked;
}
export function fill(el: HTMLElement, value: string, path = "") {
  if (path === "/contact") throw new Error("פנייה לניהול נכתבת רק בידי המשתמש. אם כבר כתב אותה בשיחה, שלח אותה כלשונה ב-send_to_management.");
  if (el instanceof HTMLSelectElement) {
    const option = [...el.options].find((o) => o.value === value || o.label.trim() === value.trim());
    if (!option) throw new Error(`אין אפשרות "${value}". הקיימות: ${[...el.options].map((o) => o.label).slice(0, 40).join(", ")}`);
    value = option.value;
  } else if (el instanceof HTMLInputElement && ["checkbox", "radio"].includes(el.type)) { if (el.checked !== (value === "true")) el.click(); return; }
  else if (el instanceof HTMLInputElement && el.type === "file") throw new Error("רק המשתמש יכול לבחור קובץ מהמחשב. הדרך אותו ב-show_guide.");
  else if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) throw new Error("זה אינו שדה שאפשר למלא.");
  // React מאזין לערך המקורי של הדפדפן, ולכן משתמשים ב-setter של האב.
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
  if (el instanceof HTMLInputElement && el.type !== "range") { el.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); }
}
