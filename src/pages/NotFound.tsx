import { Link } from "react-router-dom";
import { ServiceCards } from "../components/Public";

export default function NotFound() {
  return (
    <div>
      <h1 className="font-display text-3xl text-ink sm:text-4xl">העמוד לא נמצא</h1>
      <p className="mt-3 max-w-xl leading-7 text-ink/80">ייתכן שהכתובת הוקלדה עם טעות, או שהעמוד הועבר. אפשר לחזור לדף הבית או לבחור שירות מהרשימה.</p>
      <Link to="/" className="btn btn-primary mt-6">לדף הבית</Link>
      <div className="mt-10"><ServiceCards level="h2" /></div>
    </div>
  );
}
