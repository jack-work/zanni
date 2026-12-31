"use strict";

const PLAIN = { title: "figaro", body: "Something waits for you.", navigate: "./" };
const PASSED = ["body", "lang", "dir", "tag", "silent", "requireInteraction", "timestamp"];

const PATIENCE_MS = 700;

const words = (v) => (typeof v === "string" ? v : "");

function read(data) {
  try {
    const said = data ? data.json() : null;
    return said && typeof said === "object" ? said : {};
  } catch {
    return {};
  }
}

function shown(said) {
  const n = said.notification;
  if (!n || typeof n !== "object" || !words(n.title)) return PLAIN;
  return n;
}

function options(n, standsOut) {
  const out = { data: { navigate: words(n.navigate) } };
  for (const key of PASSED) if (n[key] !== undefined) out[key] = n[key];
  if (words(n.tag)) out.renotify = n.silent !== true;
  if (standsOut) out.requireInteraction = true;
  return out;
}

async function takeAway(tags) {
  const gone = new Set(Array.isArray(tags) ? tags.map(words).filter(Boolean) : []);
  if (gone.size === 0) return;
  for (const n of await self.registration.getNotifications()) if (gone.has(n.tag)) n.close();
}

async function onPush(said) {
  await takeAway(said.away);
  if (said.notification === undefined && Array.isArray(said.away)) return;
  const n = shown(said);
  await self.registration.showNotification(words(n.title), options(n, said.stands_out === true));
}

function allowed(navigate) {
  const home = new URL(self.registration.scope);
  const beside = home.host.slice(home.host.indexOf("."));
  try {
    const to = new URL(navigate, home);
    if (to.username || to.password) return home.href;
    if (to.href.startsWith(home.href)) return to.href;
    const other = to.host !== home.host && to.host.endsWith(beside);
    if (other && to.protocol === home.protocol) return to.href;
  } catch {
    return home.href;
  }
  return home.href;
}

async function pageHere() {
  const pages = await self.clients.matchAll({ type: "window" });
  return pages.find((p) => p.focused) || pages.find((p) => p.visibilityState === "visible") || pages[0];
}

const takes = (page, to) =>
  new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    const late = setTimeout(() => done(false), PATIENCE_MS);
    port1.onmessage = () => {
      clearTimeout(late);
      done(true);
    };
    page.postMessage({ open: to }, [port2]);
  }).catch(() => false);

async function open(navigate) {
  const to = allowed(navigate);
  const page = to.startsWith(self.registration.scope) ? await pageHere() : undefined;
  if (!page) return void (await self.clients.openWindow(to));
  await page.focus().catch(() => undefined);
  if (await takes(page, to)) return;
  await page.navigate(to).catch(() => self.clients.openWindow(to));
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => e.waitUntil(onPush(read(e.data))));
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(open(words(e.notification.data && e.notification.data.navigate)));
});
