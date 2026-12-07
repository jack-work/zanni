import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { checkTopEdge, formatTopEdgeCheck } from "../vendor/ios-pwa-top-blur/ios-top-edge-check.js";

type Rect = { top: number; bottom: number; height: number; width: number } | null;

const r = (n: number) => Math.round(n * 10) / 10;

function rectOf(sel: string): Rect {
  const n = document.querySelector(sel);
  if (!n) return null;
  const b = n.getBoundingClientRect();
  return { top: r(b.top), bottom: r(b.bottom), height: r(b.height), width: r(b.width) };
}

function showRect(name: string, b: Rect): string {
  return b ? `${name} top ${b.top} bottom ${b.bottom} (${b.width}x${b.height})` : `${name} absent`;
}

function iosVersion(ua: string): string {
  const os = /OS (\d+)_(\d+)(?:_(\d+))?/.exec(ua);
  const version = /Version\/(\d+(?:\.\d+)*)/.exec(ua);
  return [os ? "OS " + os.slice(1).filter(Boolean).join(".") : "", version ? "Version " + version[1] : ""].filter(Boolean).join(", ") || "unknown";
}

function probe(host: HTMLElement, name: string): CSSStyleDeclaration {
  return getComputedStyle(host.querySelector(".fw-diag-" + name) as Element);
}

function readProbes(host: HTMLElement) {
  const inset = probe(host, "inset");
  const px = (v: string) => r(parseFloat(v) || 0);
  return {
    insets: [inset.paddingTop, inset.paddingRight, inset.paddingBottom, inset.paddingLeft].map(px).join(" "),
    units: ["vh", "svh", "lvh", "dvh"].map((u) => u + " " + px(probe(host, u).height)).join(", "),
  };
}

function rootVars(): string {
  const s = getComputedStyle(document.documentElement);
  return ["--zr-vv-h", "--zr-vv-top", "--zr-kb"].map((k) => k.slice(5) + " " + (s.getPropertyValue(k).trim() || "-")).join(", ");
}

function frameLine(): string {
  const vv = window.visualViewport;
  const t = Math.round(performance.now() / 100) / 10;
  return `${t}s ih ${innerHeight} vv ${vv ? r(vv.height) + "@" + r(vv.offsetTop) : "-"} sy ${r(scrollY)} kb ${document.documentElement.hasAttribute("data-keyboard") ? "y" : "n"}`;
}

export function measure(host: HTMLElement, frames: readonly string[]): string {
  const vv = window.visualViewport;
  const ua = navigator.userAgent;
  const modes = ["standalone", "fullscreen", "minimal-ui", "browser"].filter((m) => matchMedia(`(display-mode: ${m})`).matches);
  const meta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute("content") ?? "not set";
  const p = readProbes(host);
  const edge = checkTopEdge({ ignore: ".fw-diag" });
  const active = document.activeElement;
  const pit = document.querySelector(".zr-pit");
  const lines = [
    `ios ${iosVersion(ua)}`,
    `standalone ${String((navigator as Navigator & { standalone?: boolean }).standalone)} mode ${modes.join(",") || "none"} ${matchMedia("(orientation: portrait)").matches ? "portrait" : "landscape"}`,
    `screen ${screen.width}x${screen.height} @${devicePixelRatio}x`,
    `inner ${innerWidth}x${innerHeight} client ${document.documentElement.clientWidth}x${document.documentElement.clientHeight}`,
    `vv ${vv ? `${r(vv.width)}x${r(vv.height)} top ${r(vv.offsetTop)} page ${r(vv.pageTop)} scale ${r(vv.scale)}` : "none"}`,
    `scroll ${r(scrollX)},${r(scrollY)} doc ${r(document.documentElement.scrollTop)}`,
    `safe t r b l ${p.insets}`,
    p.units,
    rootVars() + `, rest ${rectOf(".zr-rest-probe")?.height ?? "-"}`,
    `keyboard ${document.documentElement.hasAttribute("data-keyboard") ? "open" : "closed"} focus ${active && active !== document.body ? active.tagName.toLowerCase() + (active.className && typeof active.className === "string" ? "." + active.className.split(" ")[0] : "") : "none"}`,
    showRect("html", rectOf("html")),
    showRect("body", rectOf("body")),
    showRect("shell", rectOf(".zr-shell")),
    showRect("bar", rectOf(".fw-status")),
    showRect("composer", rectOf(".zr-pit-head")),
    showRect("pit", rectOf(".zr-pit")) + (pit ? " snap " + pit.getAttribute("data-snap") : ""),
    `status bar meta ${meta}`,
    `top edge ${edge.verdict}: ${edge.container ? describe(edge.container) : "none"} colour ${edge.estimatedColor ?? "-"} hit ${edge.hit ? describe(edge.hit) : "none"}`,
    ...formatTopEdgeCheck(edge)
      .split("\n")
      .filter((l) => !l.startsWith("· This is an estimate") && !l.includes("can't be read from the page")),
    "frames:",
    ...frames,
    `ua ${ua}`,
  ];
  return lines.join("\n");
}

function describe(el: Element): string {
  const cls = typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).join(".") : "";
  return el.tagName.toLowerCase() + cls;
}

export default function Diag({ onClose }: { onClose: () => void }) {
  const host = useRef<HTMLElement | null>(null);
  const frames = useRef<string[]>([]);
  const [text, setText] = useState("");
  useEffect(() => {
    let last = "";
    let queued = 0;
    const paint = () => {
      queued = 0;
      const key = `${innerHeight}:${window.visualViewport?.height}:${window.visualViewport?.offsetTop}:${scrollY}`;
      if (key !== last) {
        last = key;
        frames.current = [...frames.current, frameLine()].slice(-6);
      }
      if (host.current) setText(measure(host.current, frames.current));
    };
    const soon = () => {
      if (!queued) queued = requestAnimationFrame(paint);
    };
    const vv = window.visualViewport;
    paint();
    const every = setInterval(soon, 500);
    vv?.addEventListener("resize", soon);
    vv?.addEventListener("scroll", soon);
    window.addEventListener("resize", soon);
    window.addEventListener("scroll", soon, true);
    document.addEventListener("focusin", soon);
    document.addEventListener("focusout", soon);
    return () => {
      clearInterval(every);
      cancelAnimationFrame(queued);
      vv?.removeEventListener("resize", soon);
      vv?.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
      window.removeEventListener("scroll", soon, true);
      document.removeEventListener("focusin", soon);
      document.removeEventListener("focusout", soon);
    };
  }, []);
  return createPortal(
    <aside className="fw-diag" ref={host} aria-label="Diagnostics">
      <div className="fw-diag-probes" aria-hidden="true">
        <div className="fw-diag-inset" />
        <div className="fw-diag-vh" />
        <div className="fw-diag-svh" />
        <div className="fw-diag-lvh" />
        <div className="fw-diag-dvh" />
      </div>
      <pre className="fw-diag-text">{text}</pre>
      <button type="button" className="fw-diag-close" onClick={onClose}>
        hide diag
      </button>
    </aside>,
    document.body,
  );
}
