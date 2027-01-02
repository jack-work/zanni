import { createRequire } from "node:module";
import { AriaClient } from "figaro-forms/aria";
import type { Dial } from "figaro-forms";

const require = createRequire(import.meta.url);
export const mock = require("../../examples/aria-mock.js") as {
  create(o: { step?: number; pageBytes?: number; declared?: string[]; outfits?: string[]; forms?: Record<string, unknown>; system?: Record<string, string>; pick?: { gateway?: string; hold?: boolean; drop?: boolean; as?: { via: string; principal: string; box?: string; providers?: string[] }; owners?: string[] }; writable?: string[]; denied?: Record<string, string> }): MockCore;
  EVIL: string;
  BIDI: string;
};

export interface MockCore {
  ids: Record<"main" | "lane" | "spain" | "engineer" | "forms", string>;
  dial: Dial;
  sent?: { id: string; text: string }[];
  interrupts?: string[];
  sets?: { id: string; keys: string[] }[];
  calls: { method: string; params: Record<string, unknown> }[];
  dropped: number;
  drop(): number;
  cut(): number;
  mend(): void;
  setQueue(aria: string, root: unknown): void;
  running(id: string): boolean;
}

export const EVIL = mock.EVIL;
export const BIDI = mock.BIDI;

export function mockEndpoint(step = 1, pageBytes = 3000, declared?: string[], outfits?: string[]): { core: MockCore; client: AriaClient } {
  const core = mock.create({ step, pageBytes, ...(declared ? { declared } : {}), ...(outfits ? { outfits } : {}) });
  const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  return { core, client };
}
