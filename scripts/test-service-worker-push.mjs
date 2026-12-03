import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

// Browser check for public/sw.js. It serves the real file from a throwaway
// origin, registers the worker, delivers pushes through the browser's own push
// channel (CDP ServiceWorker.deliverPushMessage) and reads the displayed
// notifications back with registration.getNotifications().
//
// Prerequisites (not part of package.json, so CI stays light):
//   npm i --no-save playwright-core
//   CHROME_PATH=/usr/bin/chromium node scripts/test-service-worker-push.mjs
const PUBLIC_DIR = process.env.PUBLIC_DIR ?? path.resolve(import.meta.dirname, "..", "public");
const CHROME_PATH = process.env.CHROME_PATH ?? "/usr/bin/chromium";
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " :: " + detail : ""}`);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><meta charset="utf-8"><title>oblee sw harness</title>
      <script>window.swReady = navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready);</script>`);
    return;
  }
  const file = path.join(PUBLIC_DIR, url.pathname);
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file)) {
    res.writeHead(404);
    res.end();
    return;
  }
  const ext = path.extname(file);
  res.writeHead(200, {
    "content-type": ext === ".js" ? "application/javascript" : ext === ".png" ? "image/png" : "application/octet-stream",
    "service-worker-allowed": "/",
    "cache-control": "no-store",
  });
  res.end(fs.readFileSync(file));
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
console.log("origin", origin);

const browser = await chromium.launch({
  executablePath: CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const context = await browser.newContext();
const page = await context.newPage();

const cdp = await context.newCDPSession(page);
await cdp.send("ServiceWorker.enable");

let registrationId = null;
cdp.on("ServiceWorker.workerRegistrationUpdated", (event) => {
  for (const registration of event.registrations ?? []) {
    if (registration.scopeURL === `${origin}/` || registration.scopeURL === origin) {
      registrationId = registration.registrationId;
    }
  }
});

await context.grantPermissions(["notifications"], { origin });
await page.goto(origin);
await page.evaluate(() => window.swReady);
await page.waitForFunction(() => navigator.serviceWorker.controller !== null || navigator.serviceWorker.ready);

const permission = await page.evaluate(() => Notification.permission);
check("notification permission granted", permission === "granted", permission);

for (let i = 0; i < 50 && !registrationId; i += 1) {
  await page.waitForTimeout(100);
}
check("service worker registration observed", Boolean(registrationId), String(registrationId));

async function deliver(payload) {
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin,
    registrationId,
    data: JSON.stringify(payload),
  });
  await page.waitForTimeout(500);
}

async function notifications() {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const list = await registration.getNotifications();
    return list.map((item) => ({
      title: item.title,
      body: item.body,
      tag: item.tag,
      data: item.data,
    }));
  });
}

// 1. A real push delivered by the browser push service is displayed by the SW.
await page.evaluate(async () => {
  const registration = await navigator.serviceWorker.ready;
  for (const item of await registration.getNotifications()) item.close();
});
await deliver({
  title: "Oblee test notification",
  body: "Browser alerts are working.",
  tag: "oblee-test",
  url: "/notifications",
  notificationId: "test-1",
  test: true,
});
let list = await notifications();
check(
  "service worker displays a delivered push",
  list.length === 1 && list[0].title === "Oblee test notification",
  JSON.stringify(list),
);
check("displayed notification keeps its click target", list[0]?.data?.url === "/notifications", JSON.stringify(list[0]?.data));

// 2. With the app visible, a reminder is left to the in-app popup.
await page.evaluate(async () => {
  const registration = await navigator.serviceWorker.ready;
  for (const item of await registration.getNotifications()) item.close();
});
await deliver({
  title: "Tomorrow: Rooftop Party",
  body: "Reminder: Rooftop Party at 7:30 PM",
  tag: "oblee-n1",
  url: "/notifications",
  notificationId: "n1",
});
list = await notifications();
check("a focused tab suppresses the OS notification", list.length === 0, JSON.stringify(list));

// 3. No Oblee tab open: the same push is displayed (closed-browser path).
await page.evaluate(async () => {
  const registration = await navigator.serviceWorker.ready;
  for (const item of await registration.getNotifications()) item.close();
});
await page.goto("about:blank");
await page.waitForTimeout(300);
await deliver({
  title: "Tomorrow: Rooftop Party",
  body: "Reminder: Rooftop Party at 7:30 PM",
  tag: "oblee-n1",
  url: "/notifications",
  notificationId: "n1",
});
await page.goto(origin);
await page.evaluate(() => window.swReady);
list = await notifications();
check(
  "a push is displayed with no Oblee tab open",
  list.length === 1 && list[0].title === "Tomorrow: Rooftop Party",
  JSON.stringify(list),
);

// 4. A hostile click target is replaced with the notification centre.
await page.evaluate(async () => {
  const registration = await navigator.serviceWorker.ready;
  for (const item of await registration.getNotifications()) item.close();
});
await page.goto("about:blank");
await page.waitForTimeout(300);
await deliver({
  title: "Reminder",
  body: "Bad target",
  url: "//evil.example/path",
  test: true,
});
await page.goto(origin);
await page.evaluate(() => window.swReady);
list = await notifications();
check(
  "protocol-relative targets fall back to /notifications",
  list.length === 1 && list[0].data?.url === "/notifications",
  JSON.stringify(list),
);

await browser.close();
server.close();

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} browser checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
