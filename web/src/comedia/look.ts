import type { TreeLook } from "zanni-react";

const COLOR = /^#[0-9a-f]{6}$/i;
const FAR = 100_000;

const place = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= FAR;

export function pointIn(v: unknown): { readonly x: number; readonly y: number } | undefined {
  const { x, y } = (v ?? {}) as Record<string, unknown>;
  return place(x) && place(y) ? { x, y } : undefined;
}

export function lookIn(root: Readonly<Record<string, unknown>>): TreeLook | undefined {
  const ui = root.ui;
  if (typeof ui !== "object" || ui === null || Array.isArray(ui)) return undefined;
  const { color, layout } = ui as Record<string, unknown>;
  const look: TreeLook = {
    ...(typeof color === "string" && COLOR.test(color) && { color }),
    ...((layout === "down" || layout === "across") && { layout }),
    ...pointIn(ui),
  };
  return Object.keys(look).length > 0 ? look : undefined;
}
