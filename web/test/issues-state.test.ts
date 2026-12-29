import { createStore } from "jotai";
import { AriaClient } from "figaro-forms/aria";
import { afterEach, describe, expect, it } from "vitest";
import { issuesAtom, openIssueAtom } from "../src/order/issues-state";
import { ROOTS_CAP } from "../src/order/issue-tree";
import { orderClientAtom } from "../src/order/state";
import { mock } from "./mock";

const ROOTS = "@7e1a00000000000000000000000000ff";
const A = "@7e1a0000000000000000000000000001";
const B = "@7e1a0000000000000000000000000002";

const issue = (o: Record<string, unknown>) => ({ praxis: { topic: "tessera", k: 0, n: 1, status: "claimed", summary: "invented", ...o } });

async function until<T>(read: () => T | undefined): Promise<T> {
  for (let i = 0; i < 300; i++) {
    const v = read();
    if (v !== undefined) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("never arrived");
}

function endpoint(search = "?roots=" + ROOTS, hash = "#/issues") {
  window.history.replaceState(null, "", "/" + search + hash);
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1 });
  const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  const store = createStore();
  store.set(orderClientAtom, client);
  const stop = store.sub(issuesAtom, () => {});
  return { core, store, close: () => (stop(), client.close()) };
}

afterEach(() => window.history.replaceState(null, "", "/"));

describe("the issues read", () => {
  it("walks the roots form to the issues and grows when a child is minted", async () => {
    const { core, store, close } = endpoint();
    core.setForm(ROOTS, { rows: [{ form: A, topic: "tessera", status: "split", updated_at: "2026-01-01T00:00:00Z" }] });
    core.setForm(A, issue({ status: "split", children: [{ id: "c0ffee112233", state: "pending", k: 1, summary: "to come", status: "claimed" }] }));
    const first = await until(() => {
      const r = store.get(issuesAtom).forest.roots[0];
      return r?.children[0]?.kind === "pending" ? r : undefined;
    });
    expect(first.key).toBe(A);
    expect(first.children[0]!.summary).toBe("to come");

    core.setForm(B, issue({ k: 1, parent_form: A, status: "in-progress", summary: "minted" }));
    core.setForm(A, issue({ status: "split", children: [{ id: "c0ffee112233", state: "minted", number: 2, k: 1, summary: "to come", status: "claimed", form: B }] }));
    const grown = await until(() => {
      const c = store.get(issuesAtom).forest.roots[0]?.children[0];
      return c?.kind === "issue" && c.status === "in-progress" ? c : undefined;
    });
    expect(grown.key).toBe(B);
    expect(store.get(issuesAtom).forest.byKey.get("pending:c0ffee112233")).toBe(grown);

    core.setForm(B, issue({ k: 1, parent_form: A, status: "done", summary: "minted" }));
    await until(() => (store.get(issuesAtom).forest.byKey.get(B)?.status === "done" ? true : undefined));
    close();
  });

  it("finds roots forms named by queue forms' issue_roots, besides ?roots=", async () => {
    window.history.replaceState(null, "", "/#/issues");
    const core = (mock as unknown as { create(o: object): any }).create({
      step: 1,
      roles: [{ id: "@c0de0101", name: "Widget Work", target: "", form: { name: "Widget Work", chartered: { kind: "queue-form", root: "@c0de0001", under: "@c0de0001" }, issue_roots: ROOTS, queue: {} } }],
      forms: { [ROOTS]: { rows: [{ form: A, topic: "tessera", status: "claimed", updated_at: "" }] }, [A]: issue({}) },
    });
    const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
    const store = createStore();
    store.set(orderClientAtom, client);
    const stop = store.sub(issuesAtom, () => {});
    const root = await until(() => store.get(issuesAtom).forest.roots[0]);
    expect(root.key).toBe(A);
    expect(store.get(issuesAtom).roots.map((r) => r.form)).toEqual([ROOTS]);
    stop();
    client.close();
  });

  it("reads every roots form a queue form lists in issue_roots, one per repo", async () => {
    window.history.replaceState(null, "", "/#/issues");
    const OTHER = "@7e1a00000000000000000000000000fd";
    const core = (mock as unknown as { create(o: object): any }).create({
      step: 1,
      roles: [{ id: "@c0de0101", name: "Widget Work", target: "", form: { name: "Widget Work", chartered: { kind: "queue-form", root: "@c0de0001", under: "@c0de0001" }, issue_roots: [ROOTS, OTHER, "junk"], queue: {} } }],
      forms: {
        [ROOTS]: { rows: [{ form: A, topic: "tessera", status: "claimed", updated_at: "" }] },
        [OTHER]: { rows: [{ form: B, topic: "mosaic", status: "claimed", updated_at: "" }] },
        [A]: issue({}),
        [B]: issue({ topic: "mosaic" }),
      },
    });
    const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
    const store = createStore();
    store.set(orderClientAtom, client);
    const stop = store.sub(issuesAtom, () => {});
    const forest = await until(() => (store.get(issuesAtom).forest.roots.length === 2 ? store.get(issuesAtom).forest : undefined));
    expect(forest.roots.map((r) => r.key).sort()).toEqual([A, B]);
    expect(store.get(issuesAtom).roots.map((r) => r.form)).toEqual([ROOTS, OTHER]);
    stop();
    client.close();
  });

  it("reads at most ROOTS_CAP roots forms from 3000 named on a queue form and a link, and counts the rest", async () => {
    const many = (from: number) => Array.from({ length: 1500 }, (_, i) => "@7e1a" + (from + i).toString(16).padStart(28, "0"));
    const listed = many(0x10000);
    const linked = many(0x20000);
    window.history.replaceState(null, "", "/?roots=" + linked.join(",") + "#/issues");
    const core = (mock as unknown as { create(o: object): any }).create({
      step: 1,
      roles: [{ id: "@c0de0101", name: "Widget Work", target: "", form: { name: "Widget Work", chartered: { kind: "queue-form", root: "@c0de0001", under: "@c0de0001" }, issue_roots: listed, queue: {} } }],
    });
    const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
    const store = createStore();
    store.set(orderClientAtom, client);
    const stop = store.sub(issuesAtom, () => {});
    const started = performance.now();
    const read = await until(() => (store.get(issuesAtom).unread === 3000 - ROOTS_CAP ? store.get(issuesAtom) : undefined));
    expect(read.roots).toHaveLength(ROOTS_CAP);
    expect(read.roots[0]!.form).toBe(linked[0]);
    console.log("3000 roots named: first read with the cap in " + Math.round(performance.now() - started) + " ms");
    stop();
    client.close();
  });

  it("names a queue form whose issue_roots holds something that is not a form id", async () => {
    window.history.replaceState(null, "", "/#/issues");
    const core = (mock as unknown as { create(o: object): any }).create({
      step: 1,
      roles: [
        { id: "@c0de0101", name: "Widget Work", target: "", form: { name: "Widget Work", chartered: { kind: "queue-form", root: "@c0de0001", under: "@c0de0001" }, issue_roots: [ROOTS, "@short", 7], queue: {} } },
        { id: "@c0de0102", name: "Gadget Work", target: "", form: { name: "Gadget Work", chartered: { kind: "queue-form", root: "@c0de0001", under: "@c0de0001" }, issue_roots: "nothing", queue: {} } },
      ],
      forms: { [ROOTS]: { rows: [] } },
    });
    const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
    const store = createStore();
    store.set(orderClientAtom, client);
    const stop = store.sub(issuesAtom, () => {});
    const read = await until(() => (store.get(issuesAtom).malformed.length === 2 ? store.get(issuesAtom) : undefined));
    expect([...read.malformed].sort()).toEqual(["Gadget Work", "Widget Work"]);
    expect(read.roots.map((r) => r.form)).toEqual([ROOTS]);
    stop();
    client.close();
  });

  it("names a roots form it cannot read", async () => {
    const { store, close } = endpoint();
    const read = await until(() => {
      const r = store.get(issuesAtom).roots[0];
      return r && r.look !== "loading" ? r : undefined;
    });
    expect(read).toEqual({ form: ROOTS, look: "gone" });
    expect(store.get(issuesAtom).forest.roots).toEqual([]);
    close();
  });

  it("shows the tree of a deep-linked form with no roots form, climbing by parent_form", async () => {
    const { core, store, close } = endpoint("", "#/issues/" + encodeURIComponent(B));
    core.setForm(A, issue({ status: "split", children: [{ number: 2, k: 1, form: B }] }));
    core.setForm(B, issue({ k: 1, parent_form: A }));
    const forest = await until(() => {
      const f = store.get(issuesAtom).forest;
      return f.roots[0]?.children[0]?.kind === "issue" && f.roots[0].children[0].problem === undefined ? f : undefined;
    });
    expect(forest.roots.map((r) => r.key)).toEqual([A]);
    expect(forest.byKey.get(B)?.parent).toBe(A);
    close();
  });

  it("reads nothing off the issues address", async () => {
    const { store, close } = endpoint("?roots=" + ROOTS, "#/@c0de0061");
    expect(store.get(issuesAtom).forest.roots).toEqual([]);
    close();
  });

  it("opens a node by writing it into the address", () => {
    const { store, close } = endpoint();
    store.set(openIssueAtom, B);
    expect(window.location.hash).toBe("#/issues/" + encodeURIComponent(B));
    close();
  });
});
