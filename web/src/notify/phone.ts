declare global {
  interface Window {
    pushManager?: PushManager;
  }
}

export type Can = "ring" | "refused" | "home-screen" | "never";

export const WORKER = "notify-worker.js";

const standalone = (): boolean =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  matchMedia("(display-mode: standalone)").matches;

const onApplePhone = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export function can(): Can {
  if (onApplePhone() && !standalone()) return "home-screen";
  const pushes =
    window.pushManager !== undefined || ("serviceWorker" in navigator && "PushManager" in window);
  if (!pushes || !("Notification" in window)) return "never";
  return Notification.permission === "denied" ? "refused" : "ring";
}

export function deviceName(agent = navigator.userAgent, touch = navigator.maxTouchPoints): string {
  if (/iPhone|iPod/.test(agent)) return "iPhone";
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && touch > 1)) return "iPad";
  const on = /Android/.test(agent)
    ? "Android"
    : /Macintosh/.test(agent)
      ? "Mac"
      : /Windows/.test(agent)
        ? "Windows"
        : "Linux";
  const by = /Firefox\//.test(agent)
    ? "Firefox"
    : /Edg\//.test(agent)
      ? "Edge"
      : /Chrom(e|ium)\//.test(agent)
        ? "Chrome"
        : "Safari";
  return by + " on " + on;
}

export async function idOf(endpoint: string): Promise<string> {
  const sum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return [...new Uint8Array(sum).subarray(0, 8)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const plain = atob(key.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(plain, (c) => c.charCodeAt(0));
}

async function registered(): Promise<ServiceWorkerRegistration | undefined> {
  if (!("serviceWorker" in navigator)) return undefined;
  const scope = new URL("./", document.baseURI).href;
  const all = await navigator.serviceWorker.getRegistrations();
  return all.find((r) => r.scope === scope);
}

async function manager(): Promise<PushManager | undefined> {
  return window.pushManager ?? (await registered())?.pushManager;
}

export async function subscribed(): Promise<string | undefined> {
  const sub = await (await manager())?.getSubscription();
  return sub ? idOf(sub.endpoint) : undefined;
}

function activated(reg: ServiceWorkerRegistration): Promise<void> {
  const worker = reg.installing ?? reg.waiting ?? reg.active;
  if (!worker || worker.state === "activated") return Promise.resolve();
  return new Promise((done, broke) => {
    worker.addEventListener("statechange", () => {
      if (worker.state === "activated") done();
      if (worker.state === "redundant") broke(new Error("The browser did not start its part."));
    });
  });
}

async function managerForNew(): Promise<PushManager> {
  if (window.pushManager) return window.pushManager;
  const reg = await navigator.serviceWorker.register(WORKER, { updateViaCache: "none" });
  await activated(reg);
  return reg.pushManager;
}

export async function subscribe(key: string): Promise<PushSubscriptionJSON | "refused"> {
  if ((await Notification.requestPermission()) !== "granted") return "refused";
  const pushes = await managerForNew();
  const wanted = { userVisibleOnly: true, applicationServerKey: keyBytes(key) };
  try {
    return (await pushes.subscribe(wanted)).toJSON();
  } catch (broke) {
    const old = await pushes.getSubscription();
    if (!old) throw broke;
    await old.unsubscribe();
    return (await pushes.subscribe(wanted)).toJSON();
  }
}

export async function forget(): Promise<void> {
  await (await (await manager())?.getSubscription())?.unsubscribe();
  await (await registered())?.unregister();
}
