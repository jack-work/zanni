import { glyphs, voiceGlyph } from "../../index";

export type PitRowId = "tail-fork" | "fork-at" | "voice" | "hands-free" | "queue" | "models" | "outfits" | "state";
export type PitView = "list" | "models" | "outfits" | "state" | "fork-at" | "tree" | "queue" | "settings";

export interface PitRowSpec {
  readonly id: PitRowId;
  readonly label: string;
  readonly glyph: string;
}

export const PIT_ROWS: readonly PitRowSpec[] = [
  { id: "tail-fork", label: "Fork at the tail", glyph: glyphs.fork },
  { id: "fork-at", label: "Fork at turn", glyph: glyphs.fork },
  { id: "voice", label: "Read aloud", glyph: glyphs["audio.play"] },
  { id: "hands-free", label: "Hands-free", glyph: voiceGlyph },
  { id: "queue", label: "Queue", glyph: glyphs["pit.queue"] },
  { id: "models", label: "Model", glyph: glyphs["pit.models"] },
  { id: "outfits", label: "Outfit", glyph: glyphs["pit.models"] },
  { id: "state", label: "State", glyph: glyphs["pit.form"] },
];

export function pick(root: unknown, path: string): unknown {
  let cur: unknown = root;
  for (const seg of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

export function valueAt(root: unknown, path: string): string | undefined {
  const cur = pick(root, path);
  return typeof cur === "string" ? cur : cur === undefined || cur === null ? undefined : JSON.stringify(cur);
}

export const EFFORT_KEY = "system.thinking_effort";
export const FORKED_FROM_KEY = "system.forked_from";
