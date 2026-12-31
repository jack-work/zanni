import type { TreeInput } from "./tree-source";

const at = (key: string): string => "zr.draft." + key;

export function keptInput(key: string | undefined): TreeInput {
  if (!key) return {};
  try {
    const kept = JSON.parse(localStorage.getItem(at(key)) ?? "{}") as TreeInput;
    return {
      ...(typeof kept.choice === "string" && { choice: kept.choice }),
      ...(typeof kept.text === "string" && { text: kept.text }),
    };
  } catch {
    return {};
  }
}

export function keepInput(key: string | undefined, { choice, text }: TreeInput): void {
  if (!key) return;
  try {
    if (choice === undefined && !text) localStorage.removeItem(at(key));
    else localStorage.setItem(at(key), JSON.stringify({ choice, text }));
  } catch {
    return;
  }
}
