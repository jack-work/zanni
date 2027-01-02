import {
  checkTopEdge, type TopEdgeCheck,
} from "../../vendor/ios-pwa-top-blur/ios-top-edge-check.js";

export interface Box {
  readonly top: number;
  readonly bottom: number;
  readonly height: number;
  readonly width: number;
}

export interface View {
  readonly width: number;
  readonly height: number;
  readonly top: number;
  readonly pageTop: number;
  readonly scale: number;
}

const UNITS = ["vh", "svh", "lvh", "dvh"] as const;
const MODES = ["standalone", "fullscreen", "minimal-ui", "browser"];

export interface Reading {
  readonly system: string;
  readonly version: string;
  readonly standalone: boolean | undefined;
  readonly modes: readonly string[];
  readonly portrait: boolean;
  readonly screen: { readonly width: number; readonly height: number; readonly ratio: number };
  readonly inner: { readonly width: number; readonly height: number };
  readonly client: { readonly width: number; readonly height: number };
  readonly view: View | undefined;
  readonly scroll: { readonly x: number; readonly y: number; readonly root: number };
  readonly safe: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly units: Readonly<Record<(typeof UNITS)[number], number>>;
  readonly vars: { readonly height: string; readonly top: string; readonly keyboard: string };
  readonly rest: number | undefined;
  readonly keyboard: boolean;
  readonly focus: string;
  readonly page: Box | undefined;
  readonly bodyBox: Box | undefined;
  readonly shell: Box | undefined;
  readonly bar: Box | undefined;
  readonly barColor: string;
  readonly barPad: number;
  readonly composer: Box | undefined;
  readonly input: Box | undefined;
  readonly pit: Box | undefined;
  readonly snap: string;
  readonly statusStyle: string;
  readonly edge: TopEdgeCheck;
}

export const round = (n: number): number => Math.round(n * 10) / 10;

export const keyboardOpen = (): boolean => document.documentElement.hasAttribute("data-keyboard");

export function nameOf(el: Element | null | undefined): string {
  if (!el) return "none";
  const classes = typeof el.className === "string" ? el.className.trim() : "";
  return el.tagName.toLowerCase() + (classes ? "." + classes.split(/\s+/).join(".") : "");
}

export const focusName = (el: Element | null = document.activeElement): string =>
  el === document.body ? "none" : nameOf(el);

export function boxOf(sel: string): Box | undefined {
  const b = document.querySelector(sel)?.getBoundingClientRect();
  if (!b) return undefined;
  return {
    top: round(b.top), bottom: round(b.bottom), height: round(b.height), width: round(b.width),
  };
}

export function viewNow(): View | undefined {
  const vv = window.visualViewport;
  return vv ? {
    width: round(vv.width), height: round(vv.height), top: round(vv.offsetTop),
    pageTop: round(vv.pageTop), scale: round(vv.scale),
  } : undefined;
}

function probed(): Pick<Reading, "safe" | "units"> {
  const host = document.createElement("div");
  host.className = "fw-diag-probes";
  host.setAttribute("aria-hidden", "true");
  const add = (name: string): CSSStyleDeclaration => {
    const probe = document.createElement("div");
    probe.className = "fw-diag-" + name;
    host.appendChild(probe);
    return getComputedStyle(probe);
  };
  const px = (v: string): number => round(parseFloat(v) || 0);
  const inset = add("inset");
  const heights = UNITS.map((u) => [u, add(u)] as const);
  document.body.appendChild(host);
  try {
    return {
      safe: {
        top: px(inset.paddingTop), right: px(inset.paddingRight),
        bottom: px(inset.paddingBottom), left: px(inset.paddingLeft),
      },
      units: Object.fromEntries(
        heights.map(([u, s]) => [u, px(s.height)]),
      ) as Reading["units"],
    };
  } finally {
    host.remove();
  }
}

function hexOf(color: string): string {
  const m = /^rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,/\s]+([\d.]+))?\)$/.exec(color);
  if (!m || m[4] === "0") return "none";
  return m.slice(1, 4).map((v) => Number(v).toString(16).padStart(2, "0")).join("");
}

export function readPhone(): Reading {
  const ua = navigator.userAgent;
  const root = document.documentElement;
  const vars = getComputedStyle(root);
  const bar = document.querySelector(".fw-status");
  const barStyle = bar ? getComputedStyle(bar) : undefined;
  return {
    system: /OS (\d+(?:_\d+)*)/.exec(ua)?.[1]?.replaceAll("_", ".") ?? "",
    version: /Version\/(\d+(?:\.\d+)*)/.exec(ua)?.[1] ?? "",
    standalone: (navigator as Navigator & { standalone?: boolean }).standalone,
    modes: MODES.filter((m) => matchMedia(`(display-mode: ${m})`).matches),
    portrait: matchMedia("(orientation: portrait)").matches,
    screen: { width: screen.width, height: screen.height, ratio: devicePixelRatio },
    inner: { width: innerWidth, height: innerHeight },
    client: { width: root.clientWidth, height: root.clientHeight },
    view: viewNow(),
    scroll: { x: round(scrollX), y: round(scrollY), root: round(root.scrollTop) },
    ...probed(),
    vars: {
      height: vars.getPropertyValue("--zr-vv-h").trim(),
      top: vars.getPropertyValue("--zr-vv-top").trim(),
      keyboard: vars.getPropertyValue("--zr-kb").trim(),
    },
    rest: boxOf(".zr-rest-probe")?.height,
    keyboard: keyboardOpen(),
    focus: focusName(),
    page: boxOf("html"),
    bodyBox: boxOf("body"),
    shell: boxOf(".zr-shell"),
    bar: boxOf(".fw-status"),
    barColor: hexOf(barStyle?.backgroundColor ?? ""),
    barPad: round(parseFloat(barStyle?.paddingTop ?? "") || 0),
    composer: boxOf(".zr-pit-head"),
    input: boxOf(".zr-pit-head .zr-input"),
    pit: boxOf(".zr-pit"),
    snap: document.querySelector(".zr-pit")?.getAttribute("data-snap") ?? "",
    statusStyle: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
      ?.getAttribute("content") ?? "",
    edge: checkTopEdge({ ignore: ".fw-diag, .fw-diag-probes" }),
  };
}
