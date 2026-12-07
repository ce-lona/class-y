self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  event.respondWith(fetch(event.request));
});

// Push nach Kursende: „Kurs gegeben?“ mit den Aktionen Gegeben / Ausgefallen. Benachrichtigungen
// (send-notifications) bringen title, body, url und tag mit; ein Tipp öffnet url.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "class-y", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "class-y";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag || (data.slotId && data.date ? `course-${data.slotId}-${data.date}` : undefined),
      data: { url: data.url || "/courses" },
      actions: data.slotId
        ? [
            { action: "completed", title: "Gegeben" },
            { action: "cancelled", title: "Ausgefallen" },
          ]
        : [],
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const base = (event.notification.data && event.notification.data.url) || "/courses";
  // Erfasst wird in der App mit der Sitzung der Person (/courses/confirm), nicht im Service Worker.
  const url =
    event.action === "completed" || event.action === "cancelled"
      ? `${base}${base.includes("?") ? "&" : "?"}status=${event.action}`
      : base;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client && "navigate" in client) {
          return client.navigate(url).then((c) => (c ? c.focus() : undefined));
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
