import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatTopEdgeCheck } from "../vendor/ios-pwa-top-blur/ios-top-edge-check.js";
import {
  keyboardOpen, nameOf, readPhone, viewNow, type Box, type Reading, type View,
} from "./phone/reading";

const boxLine = (name: string, b: Box | undefined): string =>
  b ? `${name} top ${b.top} bottom ${b.bottom} (${b.width}x${b.height})` : `${name} absent`;

const viewLine = (v: View | undefined): string =>
  v ? `${v.width}x${v.height} top ${v.top} page ${v.pageTop} scale ${v.scale}` : "none";

function frameLine(): string {
  const v = viewNow();
  const t = Math.round(performance.now() / 100) / 10;
  return `${t}s ih ${innerHeight} vv ${v ? v.height + "@" + v.top : "-"}`
    + ` sy ${Math.round(scrollY)} kb ${keyboardOpen() ? "y" : "n"}`;
}

function panelText(p: Reading, frames: readonly string[]): string {
  const ios = [p.system && "OS " + p.system, p.version && "Version " + p.version];
  const { edge, safe, vars } = p;
  return [
    `ios ${ios.filter(Boolean).join(", ") || "unknown"}`,
    `standalone ${String(p.standalone)} mode ${p.modes.join(",") || "none"}`
      + ` ${p.portrait ? "portrait" : "landscape"}`,
    `screen ${p.screen.width}x${p.screen.height} @${p.screen.ratio}x`,
    `inner ${p.inner.width}x${p.inner.height} client ${p.client.width}x${p.client.height}`,
    `vv ${viewLine(p.view)}`,
    `scroll ${p.scroll.x},${p.scroll.y} doc ${p.scroll.root}`,
    `safe t r b l ${safe.top} ${safe.right} ${safe.bottom} ${safe.left}`,
    Object.entries(p.units).map(([u, v]) => u + " " + v).join(", "),
    `vv-h ${vars.height || "-"}, vv-top ${vars.top || "-"}, kb ${vars.keyboard || "-"}`
      + `, rest ${p.rest ?? "-"}`,
    `keyboard ${p.keyboard ? "open" : "closed"} focus ${p.focus}`,
    boxLine("html", p.page),
    boxLine("body", p.bodyBox),
    boxLine("shell", p.shell),
    boxLine("bar", p.bar) + ` pad ${p.barPad} colour ${p.barColor}`,
    boxLine("composer", p.composer),
    boxLine("input", p.input),
    boxLine("pit", p.pit) + (p.pit ? " snap " + p.snap : ""),
    `status bar meta ${p.statusStyle || "not set"}`,
    `top edge ${edge.verdict}: ${nameOf(edge.container)}`
      + ` colour ${edge.estimatedColor ?? "-"} hit ${nameOf(edge.hit)}`,
    ...formatTopEdgeCheck(edge)
      .split("\n")
      .filter((l) => !l.startsWith("· This is an estimate")
        && !l.includes("can't be read from the page")),
    "frames:",
    ...frames,
    `ua ${navigator.userAgent}`,
  ].join("\n");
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
      const vv = window.visualViewport;
      const key = `${innerHeight}:${vv?.height}:${vv?.offsetTop}:${scrollY}`;
      if (key !== last) {
        last = key;
        frames.current = [...frames.current, frameLine()].slice(-6);
      }
      if (host.current) setText(panelText(readPhone(), frames.current));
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
      <pre className="fw-diag-text">{text}</pre>
      <button type="button" className="fw-diag-close" onClick={onClose}>
        hide diag
      </button>
    </aside>,
    document.body,
  );
}
