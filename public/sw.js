/* Oblee notification service worker. No fetch handler: the app stays online-only. */
/* global self */

const ICON = "/brand/icons/icon-192.png";
const FALLBACK_URL = "/notifications";

/**
 * Only a same-origin absolute path is a safe click target. A value such as
 * "//evil.example" or "/\evil.example" also starts with "/" but the browser
 * resolves it as a protocol-relative URL, so it is rejected here.
 */
function safePath(value) {
  if (typeof value !== "string") return FALLBACK_URL;
  if (!value.startsWith("/")) return FALLBACK_URL;
  if (value.startsWith("//") || value.startsWith("/\\")) return FALLBACK_URL;
  if (value.includes("\\") || /[\u0000-\u001f]/.test(value)) return FALLBACK_URL;
  return value;
}

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  if (!data || typeof data !== "object") data = {};

  const title = typeof data.title === "string" && data.title ? data.title : "Oblee";
  const body = typeof data.body === "string" ? data.body : "";
  const tag = typeof data.tag === "string" && data.tag ? data.tag : "oblee";
  const url = safePath(data.url);

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const focused = clients.some(
        (client) => client.focused || client.visibilityState === "visible",
      );

      // A visible tab shows the in-app popup. A test push always shows so the
      // settings button can prove that the browser path works.
      if (focused && !data.test) return;

      await self.registration.showNotification(title, {
        body,
        icon: ICON,
        badge: ICON,
        tag,
        data: { url },
      });

      if (typeof data.notificationId === "string" && data.notificationId) {
        for (const client of clients) {
          client.postMessage({ type: "oblee:pushshown", id: data.notificationId });
        }
      }
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = safePath(data.url);

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clients) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) {
            try {
              await client.navigate(url);
            } catch {
              // The tab may already be on the target page.
            }
          }
          return;
        }
      }
      if (self.clients.openWindow) await self.clients.openWindow(url);
    })(),
  );
});

// Browsers rotate endpoints occasionally. The app re-saves the subscription on
// its next open, so notify any open tab instead of guessing VAPID details here.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clients) {
        client.postMessage({ type: "oblee:pushsubscriptionchange" });
      }
    })(),
  );
});
