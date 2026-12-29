import type {
  TreeAction,
  TreeDetail,
  TreeInput,
  TreeOutcome,
  TreeSnapshot,
  TreeSource,
} from "zanni-react";
import { answerAction } from "./answer";
import { augustTree } from "./august";
import type { Drawn, FormRead } from "./drawn";

const MINUTE = 60_000;
export const FIRST_MS = 3000;
export const STEP_MS = 3500;
const LAST_MS = 8000;
const DAWN = Date.UTC(2026, 0, 5, 8, 0);

type Issue = Record<string, unknown>;
type Child = { item: Issue } | { form: string };
type Children = Record<string, Child>;
type World = Record<string, { august: Issue }>;

const form = (tail: string): string => "@c0de" + tail.padStart(28, "0");
const id = (tail: string): string => "c0de" + tail.padStart(8, "0");

const role = (tail: string, name: string) => ({ role: { form: form(tail), name } });
const LEAD = role("f01", "Mill Lead");
const READER = role("f02", "Mill Reader");
const WHEEL = role("f03", "Wheel Lane");
const STONE = role("f04", "Stone Lane");
const SECOND = role("f05", "Second Stone Lane");

type Actor = ReturnType<typeof role>;

const MILL = form("b01");
const WHEEL_FORM = form("b02");
const STONES_FORM = form("b03");

const iso = (ms: number): string => new Date(ms).toISOString();

function issue(tail: string, title: string, text: string, more: Issue = {}): Issue {
  return {
    id: id(tail),
    type: "WORK",
    title,
    text,
    owner: LEAD.role,
    asked: { by: LEAD, at: iso(DAWN) },
    priority: "NEXT",
    state: "NEW",
    blocks: true,
    ...more,
  };
}

const item = (...of: Parameters<typeof issue>): Child => ({ item: issue(...of) });

const ref = (at: string, tail: string): string => at + "#" + id(tail);

const claimed = (by: Actor, until: number): Issue => ({
  state: "CLAIMED",
  claim: { by, until: iso(until) },
});

const closed = (by: Actor, value: string, more: Issue = {}): Issue => ({
  state: "CLOSED",
  close: { by, result: "DONE", proof: { kind: "LOG", value } },
  ...more,
});

function dawn(): World {
  return {
    [MILL]: {
      august: issue("b1", "Have the mill grinding before the harvest", "Ten sacks a day.", {
        spec: 1,
        priority: "NOW",
        asked: { by: { person: "miller" }, at: iso(DAWN - 90 * MINUTE), for: "miller" },
        ...claimed(LEAD, DAWN + 20 * 60 * MINUTE),
        children: {
          [id("c1")]: { form: WHEEL_FORM },
          [id("c2")]: item("c2", "Dress the millstones", "Done when the flour comes out fine."),
          [id("c3")]: item("c3", "Keep the old stone, or sell it?", "The buyer is waiting.", {
            type: "QUESTION",
            answerer: "miller",
            options: ["keep", "sell"],
            blocks: false,
          }),
          [id("c4")]: item("c4", "What shall the new sign say?", "The painter comes on Friday.", {
            type: "QUESTION",
            answerer: "miller",
            blocks: false,
          }),
        },
      }),
    },
    [WHEEL_FORM]: {
      august: issue("c1", "Mend the water wheel", "It stops when the water is low.", {
        spec: 1,
        parent: ref(MILL, "b1"),
        ...claimed(LEAD, DAWN + 12 * 60 * MINUTE),
        children: {
          [id("d1")]: item("d1", "Cut two new paddles", "Oak, as thick as the old ones.", {
            ...closed(WHEEL, "mill/paddles.log"),
          }),
          [id("d2")]: item("d2", "Grease the bearing", "Done when it turns by hand."),
          [id("d3")]: item("d3", "Read the repair of the wheel", "Does it turn at low water?", {
            type: "REVIEW",
            subject: "mill/wheel.log",
            owner: READER.role,
            after: [ref(WHEEL_FORM, "d2")],
          }),
        },
        praxis: {
          [id("e1")]: {
            by: LEAD,
            at: iso(DAWN),
            evidence: { kind: "LOG", value: "mill/first-look.log" },
            made: [id("d1"), id("d2")],
          },
        },
      }),
    },
  };
}

interface Step {
  readonly says: string;
  readonly minutes: number;
  readonly act: (world: World, now: number) => void;
}

const childrenOf = (piece: Issue): Children => (piece.children ?? {}) as Children;

function find(world: World, tail: string): Issue {
  const want = id(tail);
  for (const { august } of Object.values(world)) {
    if (august.id === want) return august;
    const kid = childrenOf(august)[want];
    if (kid && "item" in kid) return kid.item;
  }
  throw new Error("the story has no piece " + tail);
}

function set(world: World, tail: string, change: Issue): void {
  const piece = find(world, tail);
  if (change.state === "CLOSED") delete piece.claim;
  Object.assign(piece, change);
}

function say(world: World, tail: string, key: string, by: Actor, now: number, text: string): void {
  const piece = find(world, tail);
  piece.comments = { ...(piece.comments as Issue), [id(key)]: { by, at: iso(now), text } };
}

function breakUp(world: World, tail: string, key: string, now: number, log: string, kids: Issue[]) {
  const piece = find(world, tail);
  const made = kids.map((k) => ({ ...k, asked: { by: LEAD, at: iso(now) } }) as Issue);
  const named = Object.fromEntries(made.map((k) => [k.id as string, { item: k }]));
  piece.children = { ...(piece.children as Issue), ...named };
  piece.praxis = {
    ...(piece.praxis as Issue),
    [id(key)]: {
      by: LEAD,
      at: iso(now),
      evidence: { kind: "LOG", value: log },
      made: made.map((k) => k.id),
    },
  };
}

const answered = (value: string, option: string | undefined, where: string): Issue => ({
  state: "CLOSED",
  close: { by: LEAD, result: "DONE", proof: { kind: "ANSWER", option, value, where } },
});

function moveOut(world: World, tail: string, to: string): void {
  const own = find(world, tail);
  const home = Object.entries(world).find(([, f]) => id(tail) in childrenOf(f.august));
  if (!home) return;
  world[to] = { august: { ...own, spec: 1, parent: home[0] + "#" + String(home[1].august.id) } };
  childrenOf(home[1].august)[id(tail)] = { form: to };
}

const STEPS: readonly Step[] = [
  {
    says: "Wheel Lane takes the bearing.",
    minutes: 10,
    act: (w, now) => set(w, "d2", claimed(WHEEL, now + 240 * MINUTE)),
  },
  {
    says: "A first look at the stones: more work than one. Three pieces at once.",
    minutes: 25,
    act: (w, now) => {
      moveOut(w, "c2", STONES_FORM);
      set(w, "c2", claimed(LEAD, now + 600 * MINUTE));
      breakUp(w, "c2", "e2", now, "mill/stones-first-look.log", [
        issue("a1", "Lift the upper stone", "Done when it hangs free."),
        issue("a2", "Cut the furrows new", "As deep as a grain of wheat.", {
          after: [ref(STONES_FORM, "a1")],
        }),
        issue("a3", "Set the gap with a sheet of paper", "It slides, and it does not fall.", {
          after: [ref(STONES_FORM, "a2")],
        }),
      ]);
    },
  },
  {
    says: "Stone Lane takes the upper stone.",
    minutes: 5,
    act: (w, now) => set(w, "a1", claimed(STONE, now + 180 * MINUTE)),
  },
  {
    says: "The bearing is done, so the review can start.",
    minutes: 30,
    act: (w) => set(w, "d2", closed(WHEEL, "mill/bearing.log")),
  },
  {
    says: "The stone is up. The furrows are next, and they are taken.",
    minutes: 20,
    act: (w, now) => {
      set(w, "a1", closed(STONE, "mill/stone-up.log"));
      set(w, "a2", claimed(STONE, now + 90 * MINUTE));
    },
  },
  {
    says: "The reader asks for changes: the axle pin is too short.",
    minutes: 30,
    act: (w, now) => {
      say(w, "d3", "91", READER, now, "It turns, but the axle pin walks out. It is too short.");
      set(w, "d3", closed(READER, "mill/reading-1.log", { verdict: "CHANGES" }));
    },
  },
  {
    says: "That is new evidence. The wheel is broken up again: two more pieces.",
    minutes: 5,
    act: (w, now) =>
      breakUp(w, "c1", "e3", now, "mill/reading-1.log", [
        issue("d4", "Fit a longer axle pin", "Done when it stays in for an hour.", {
          priority: "NOW",
        }),
        issue("d5", "Read the repair again", "Does the pin stay in?", {
          type: "REVIEW",
          subject: "mill/pin.log",
          owner: READER.role,
          after: [ref(WHEEL_FORM, "d4")],
        }),
      ]),
  },
  {
    says: "Wheel Lane takes the pin.",
    minutes: 5,
    act: (w, now) => set(w, "d4", claimed(WHEEL, now + 180 * MINUTE)),
  },
  {
    says: "Nobody wrote a thing: the claim on the furrows ran out.",
    minutes: 60,
    act: () => {},
  },
  {
    says: "Another lane takes the furrows over.",
    minutes: 5,
    act: (w, now) => {
      set(w, "a2", claimed(SECOND, now + 180 * MINUTE));
      say(w, "a2", "92", LEAD, now, "Stone Lane fell silent. Half of the furrows are cut.");
    },
  },
  {
    says: "The miller answers: keep it.",
    minutes: 10,
    act: (w) => {
      if (find(w, "c3").state === "CLOSED") return;
      set(w, "c3", answered("Keep it, we may need it.", "keep", "at the mill door"));
    },
  },
  {
    says: "The pin holds, the second reading passes, the wheel is done.",
    minutes: 60,
    act: (w) => {
      set(w, "d4", closed(WHEEL, "mill/pin.log"));
      set(w, "d5", closed(READER, "mill/reading-2.log", { verdict: "PASS" }));
      set(w, "c1", closed(LEAD, "mill/wheel.log"));
    },
  },
];

export const STORY_STEPS = STEPS.length;

const ANSWERABLE = ["c3", "c4"];

function sceneAt(step: number, given: ReadonlyMap<string, Issue>): { world: World; now: number } {
  const world = dawn();
  let now = DAWN;
  for (const [tail, answer] of given) set(world, tail, answer);
  for (const s of STEPS.slice(0, step)) {
    now += s.minutes * MINUTE;
    s.act(world, now);
  }
  return { world, now };
}

export interface StoryState {
  readonly step: number;
  readonly says: string;
  readonly playing: boolean;
}

export class StorySource implements TreeSource {
  private readonly heard = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private tree: Drawn;
  private now = DAWN;
  private readonly given = new Map<string, Issue>();
  private shot: TreeSnapshot;
  private told: StoryState;

  constructor() {
    this.tree = this.draw(0);
    this.shot = { nodes: this.tree.nodes, standing: "live", left: 0 };
    this.told = { step: 0, says: "Morning at the mill.", playing: true };
  }

  snapshot = (): TreeSnapshot => this.shot;

  state = (): StoryState => this.told;

  subscribe = (changed: () => void): (() => void) => {
    this.heard.add(changed);
    if (this.heard.size === 1) this.wait();
    return () => {
      this.heard.delete(changed);
      if (this.heard.size === 0) clearTimeout(this.timer);
    };
  };

  open = (node: string): void => {
    if (this.actions(node).length === 0 || !this.told.playing) return;
    this.play(false);
  };

  actions = (node: string): readonly TreeAction[] => {
    const question = this.tree.questions?.get(node);
    return question ? [answerAction(question)] : [];
  };

  act = async (node: string, _action: string, input: TreeInput): Promise<TreeOutcome> => {
    const tail = ANSWERABLE.find((t) => id(t) === node);
    if (!tail || this.actions(node).length === 0) {
      return { ok: false, said: "This is not open any more." };
    }
    const words = input.text ?? input.choice ?? "";
    this.given.set(tail, answered(words, input.choice, "on this page"));
    this.redraw();
    return { ok: true, said: "Written, Mill Lead knows." };
  };

  detail = (node: string): TreeDetail | undefined =>
    this.tree.details.get(node)?.(this.now);

  play = (playing: boolean): void => {
    this.told = { ...this.told, playing };
    this.wait();
    this.tell();
  };

  private redraw(step = this.told.step): void {
    this.tree = this.draw(step);
    this.shot = { nodes: this.tree.nodes, standing: "live", left: this.tree.left };
    this.tell();
  }

  goTo(step: number): void {
    if (step === 0) this.given.clear();
    this.told = {
      ...this.told,
      step,
      says: step === 0 ? "Morning at the mill, again." : (STEPS[step - 1] as Step).says,
    };
    this.redraw();
  }

  private draw(step: number): Drawn {
    const { world, now } = sceneAt(step, this.given);
    this.now = now;
    const read = (f: string): FormRead => {
      const root = world[f];
      return root ? { look: "ready", root: { ...root } } : { look: "gone" };
    };
    return augustTree(MILL, read, now, new Set(ANSWERABLE.map(id)));
  }

  private wait(): void {
    clearTimeout(this.timer);
    if (!this.told.playing || this.heard.size === 0) return;
    const { step } = this.told;
    const ms = step === 0 ? FIRST_MS : step === STEPS.length ? LAST_MS : STEP_MS;
    this.timer = setTimeout(() => {
      this.goTo(step === STEPS.length ? 0 : step + 1);
      this.wait();
    }, ms);
  }

  private tell(): void {
    for (const h of [...this.heard]) h();
  }
}
