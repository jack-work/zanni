const KEPT = "fw.homes";
const MOST = 200;

export const RECORD = /^[0-9a-f]{12}$/;

export type Homes = ReadonlyMap<string, string>;

function kept(): Map<string, string> {
  try {
    return new Map(JSON.parse(sessionStorage.getItem(KEPT) ?? "[]") as [string, string][]);
  } catch {
    return new Map();
  }
}

let known: Map<string, string> | undefined;

export const homes = (): Homes => (known ??= kept());

export function keepHomes(more: readonly (readonly [string, string])[]): void {
  if (more.length === 0) return;
  known = new Map([...homes(), ...more].slice(-MOST));
  try {
    sessionStorage.setItem(KEPT, JSON.stringify([...known]));
  } catch {
    return;
  }
}
