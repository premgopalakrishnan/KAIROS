/* Kairos service worker: phone notifications, and a friendly page when the installed app has no connection.
   The app itself is never cached, so it is always the latest version. */
const OFFLINE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kairos is offline</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Manrope,system-ui,sans-serif;background:#F1ECF2;color:#2F1B33}
.c{max-width:320px;text-align:center;padding:28px;border-radius:24px;background:rgba(255,255,255,.75);box-shadow:0 20px 50px -30px rgba(60,20,60,.5)}
h1{font-family:Georgia,serif;font-style:italic;font-weight:400;font-size:28px;margin:0 0 8px}p{margin:0 0 18px;color:#6b5a6b;line-height:1.5}
button{border:0;border-radius:99px;padding:12px 22px;font:700 15px Manrope,system-ui,sans-serif;color:#fff;background:#6E3A66}</style>
<div class="c"><h1>No connection</h1><p>Kairos needs the internet to fetch your numbers. Check your signal and try again.</p><button onclick="location.reload()">Try again</button></div></html>`;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("fetch", (e) => {
  // only page loads: everything else goes straight to the network as usual
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { "content-type": "text/html; charset=utf-8" } })));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Kairos", {
    body: d.body || "", tag: d.tag || "kairos", icon: "/brand/icon-192.png", badge: "/brand/icon-64.png", data: { url: "/" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if ("focus" in c) return c.focus();
    return self.clients.openWindow("/");
  }));
});
