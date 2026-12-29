import type { TreeState } from "figaro-forms/aria";
import type { Places, TreeOutcome } from "zanni-react";
import type { FormRead } from "../order/drawn";
import { formId } from "../order/charter";
import { rolesOf } from "../order/roles";
import { pointIn } from "./look";

type Point = Places[string];
type Moves = Readonly<Record<string, Point | null>>;
export type Save = (places: Moves) => Promise<TreeOutcome>;

const PLACES_NAME = "comedia looks";
const KEPT = "comedia.places";
const UNSENT = "comedia.unsent";
const SAVABLE = /^([0-9a-f]{12}|[0-9a-f]{32}|(queue:)?@([0-9a-f]{8}|[0-9a-f]{32}))$/;
const REST_MS = 1000;
const SEND_MAX = 500;

export const placesForm = (tree: TreeState): string => {
  const row = rolesOf(tree).find((r) => r.name === PLACES_NAME);
  return row ? formId(row.id) : "";
};

function pointsIn(v: unknown): Record<string, Point> {
  if (typeof v !== "object" || v === null) return {};
  const good = Object.entries(v).flatMap(([id, at]) => {
    const point = pointIn(at);
    return point ? [[id, point] as const] : [];
  });
  return Object.fromEntries(good);
}

function kept(key: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

function keep(key: string, value: object): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

const same = (a: Point | null | undefined, b: Point | null | undefined): boolean =>
  (a ?? null) === (b ?? null) || (!!a && !!b && a.x === b.x && a.y === b.y);

export class PlaceBook {
  private readonly heard = new Set<() => void>();
  private device = pointsIn(kept(KEPT));
  private saved: Record<string, Point> | undefined;
  private raw: unknown;
  private readonly unsent = new Map<string, Point | null>();
  private readonly echo = new Map<string, Point | null>();
  private neverSent = false;
  private clock: ReturnType<typeof setTimeout> | undefined;
  private sending = false;
  private failed = "";

  constructor(private readonly save?: Save) {
    if (!save) return;
    const left = kept(UNSENT);
    this.neverSent = left === undefined;
    const points = pointsIn(left);
    for (const id of Object.keys(left ?? {})) {
      if (points[id] || left?.[id] === null) this.unsent.set(id, points[id] ?? null);
    }
  }

  shown = (): Places => this.device;

  trouble = (): string => this.failed;

  subscribe = (changed: () => void): (() => void) => {
    this.heard.add(changed);
    return () => void this.heard.delete(changed);
  };

  put = (id: string, x: number, y: number): void => this.move({ [id]: { x, y } });

  forget = (id: string): void => {
    if (this.device[id]) this.move({ [id]: null });
  };

  tidy = (ids: readonly string[] = Object.keys(this.device)): void =>
    this.move(Object.fromEntries(ids.map((id) => [id, null])));

  hear = (got: FormRead | "none"): void => {
    if (got !== "none" && got.look !== "ready") return;
    const raw = got === "none" ? undefined : got.root.places;
    if (this.saved && raw === this.raw) return;
    this.raw = raw;
    this.saved = pointsIn(raw);
    this.echo.clear();
    if (this.neverSent) {
      this.neverSent = false;
      for (const [id, at] of Object.entries(this.device)) {
        if (SAVABLE.test(id) && !this.saved[id]) this.unsent.set(id, at);
      }
    }
    this.settle();
    this.sendSoon();
  };

  send = async (): Promise<void> => {
    clearTimeout(this.clock);
    if (!this.save || this.sending || this.unsent.size === 0) return;
    const now = [...this.unsent].slice(0, SEND_MAX);
    this.sending = true;
    const { ok, said } = await this.save(Object.fromEntries(now));
    this.sending = false;
    this.failed = ok ? "" : said;
    if (ok) {
      for (const [id, at] of now) {
        if (this.unsent.get(id) !== at) continue;
        this.unsent.delete(id);
        if (!same(this.saved?.[id], at)) this.echo.set(id, at);
      }
    }
    this.settle();
    if (ok) this.sendSoon();
  };

  private move(to: Moves): void {
    const device = { ...this.device };
    for (const [id, at] of Object.entries(to)) {
      delete device[id];
      if (at) device[id] = at;
      if (this.save && SAVABLE.test(id)) this.unsent.set(id, at);
    }
    this.device = device;
    this.settle();
    this.sendSoon();
  }

  private sendSoon(): void {
    clearTimeout(this.clock);
    if (this.save && this.unsent.size > 0) this.clock = setTimeout(this.send, REST_MS);
  }

  private settle(): void {
    if (this.saved) {
      const own = Object.entries(this.device).filter(([id]) => !SAVABLE.test(id));
      const all = { ...Object.fromEntries(own), ...this.saved } as Record<string, Point>;
      for (const [id, at] of [...this.echo, ...this.unsent]) {
        if (at) all[id] = at;
        else delete all[id];
      }
      const ids = Object.keys(all);
      const still = ids.length === Object.keys(this.device).length;
      if (!still || ids.some((id) => !same(all[id], this.device[id]))) {
        const rests = Object.keys(this.device).filter((id) => same(all[id], this.device[id]));
        const news = ids.filter((id) => !rests.includes(id));
        const oldFirst = [...rests, ...news].map((id) => [id, all[id] as Point] as const);
        this.device = Object.fromEntries(oldFirst);
      }
    }
    keep(KEPT, this.device);
    if (this.save && !this.neverSent) keep(UNSENT, Object.fromEntries(this.unsent));
    for (const h of [...this.heard]) h();
  }
}
