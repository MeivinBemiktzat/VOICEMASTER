// התראות בלבד. אין כאן מטמון, כדי שהאתר יתעדכן תמיד מיד.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    // כשהאתר פתוח ומוצג הוא מציג את ההתראה בעצמו.
    if (pages.some((page) => page.visibilityState === "visible" && page.focused)) { pages.forEach((page) => page.postMessage({ type: "voicemaster:check" })); return; }
    await self.registration.showNotification(String(data.title || "VoiceMaster"), { body: String(data.body || ""), icon: "/voicemaster-logo.png", tag: String(data.tag || "voicemaster"), dir: "rtl", lang: "he", data: { href: data.href } });
  })());
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = event.notification.data && event.notification.data.href, path = typeof href === "string" && /^\/(?!\/)/.test(href) ? href : "/";
  event.waitUntil((async () => {
    const page = (await self.clients.matchAll({ type: "window", includeUncontrolled: true }))[0];
    if (page) { await page.focus(); if ("navigate" in page) await page.navigate(path).catch(() => undefined); } else await self.clients.openWindow(path);
  })());
});
