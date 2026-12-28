import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AppStoreProvider } from "./lib/AppStore";
import { ToastProvider } from "./lib/ToastContext";
import { AuthProvider } from "./lib/AuthContext";
import "./index.css";

// לשונית שנשארה פתוחה מגרסה קודמת מבקשת קבצים שכבר הוחלפו: טוענים מחדש פעם אחת.
window.addEventListener("vite:preloadError", (event) => {
  const last = Number(sessionStorage.getItem("voicemaster_reloaded") || 0);
  if (Date.now() - last < 30_000) return;
  event.preventDefault();
  sessionStorage.setItem("voicemaster_reloaded", String(Date.now()));
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppStoreProvider>
          <App />
        </AppStoreProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>
);
