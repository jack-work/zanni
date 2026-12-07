import { readFileSync } from "node:fs";
import { fireEvent, render } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TreeState } from "figaro-forms/aria";
import { foldTree } from "../node_modules/figaro-forms/dist/aria/tree.js";
import { Tree, glyphs } from "zanni-react";
import { formNodes, topologyNodes, topologyOpen } from "../../packages/react/src/jotai/lib/topology";
import { search } from "../../packages/react/src/tree-find";

const dir = "../test/wave1/fixtures/tree-parity/";
const forms = JSON.parse(readFileSync(dir + "forms.json", "utf8")) as {
  attend: string;
  troupe: Record<string, unknown>;
  arias: { arias: Record<string, unknown> };
  state: Record<string, unknown>;
  captured: { tz: string };
};
const daemon = Object.keys(forms.troupe)[0]!;
const tz = process.env.TZ;

interface Row {
  depth: number;
  text: string;
  cursor: boolean;
}

interface Screen {
  above: number;
  rows: Row[];
  below: number;
}

function pager(name: string): Screen {
  const out: Screen = { above: 0, rows: [], below: 0 };
  for (const line of readFileSync(dir + name + ".txt", "utf8").split("\n")) {
    if (!line.trim()) continue;
    const more = /^ {2}… (\d+) more( above)?$/.exec(line);
    if (more) {
      if (more[2]) out.above = Number(more[1]);
      else out.below = Number(more[1]);
      continue;
    }
    const guide = /^((?:[│ ] {2}| {3})*(?:├─ |└─ ))?(.*)$/.exec(line.slice(2))!;
    out.rows.push({ depth: guide[1] ? guide[1].length / 3 : 0, text: guide[2]!, cursor: line.startsWith("▸") || line.startsWith("⌖") });
  }
  return out;
}

function web(): Row[] {
  return [...document.querySelectorAll<HTMLElement>(".zr-tree-row")].map((r) => ({
    depth: Number(r.dataset.depth),
    text: [...r.childNodes]
      .filter((n) => !(n instanceof HTMLElement && n.classList.contains("zr-tree-mark")))
      .map((n) => (n instanceof HTMLElement && n.classList.contains("zr-tree-here") ? "  " : "") + n.textContent)
      .join(""),
    cursor: r.dataset.cursor === "true",
  }));
}

function same(name: string) {
  const want = pager(name);
  const got = web();
  expect(got.slice(want.above, want.above + want.rows.length), name).toEqual(want.rows);
  expect(got.length, name + ": rows past the pager's window").toBe(want.above + want.rows.length + want.below);
}

function topology() {
  const folded = foldTree(forms.troupe as never, new Map([[daemon, { root: forms.arias, phase: "ready", error: undefined }]]) as never);
  const tree = { ready: true, freshness: "live", error: undefined, ...folded } as unknown as TreeState;
  return { tree, roots: topologyNodes(tree, forms.attend, { troupe: forms.troupe, arias: { [daemon]: forms.arias } }) };
}

function press(keys: string[]) {
  const box = document.querySelector<HTMLElement>("[role='tree']")!;
  for (const key of keys) fireEvent.keyDown(box, { key });
}

beforeAll(() => {
  process.env.TZ = forms.captured.tz;
});

afterAll(() => {
  process.env.TZ = tz;
});

describe("the web tree draws the pager's l on the same forms (fixtures/tree-parity, captured from figaro's pager in tmux)", () => {
  const steps: [string, string[]][] = [
    ["tree-open", []],
    ["tree-j", ["j"]],
    ["tree-jj", ["j", "j"]],
    ["tree-h", ["h"]],
    ["tree-h-close", ["h"]],
    ["tree-l", ["l"]],
    ["tree-k", ["k"]],
    ["tree-G", ["G"]],
    ["tree-gg", ["g", "g"]],
  ];

  it("row for row: figaros only, roles as badges, forks counted, by recency, the attended chain open", () => {
    const { tree, roots } = topology();
    render(<Tree roots={roots} mark={glyphs.select} current={forms.attend} defaultOpen={topologyOpen(tree, forms.attend)} />);
    for (const [name, keys] of steps) {
      press(keys);
      same(name);
    }
  });

  it("zM closes every branch down to the node row, which reads its own keys inline", () => {
    const { tree, roots } = topology();
    render(<Tree roots={roots} mark={glyphs.select} current={forms.attend} defaultOpen={topologyOpen(tree, forms.attend)} />);
    press(["g", "g", "z", "M"]);
    same("tree-zM");
  });

  it("a canary: the pre-0.102 rows, roles drawn and every key counted, do not pass", () => {
    const { tree, roots } = topology();
    const role = { id: "@c0de0001", label: "@king", count: 1, peek: "", role: "\u2192 massager-zebra" };
    const arias = roots[0]!.children![0]!;
    const stale = [{ ...roots[0]!, children: [{ ...arias, children: [role, ...arias.children!] }] }];
    render(<Tree roots={stale} mark={glyphs.select} current={forms.attend} defaultOpen={topologyOpen(tree, forms.attend)} />);
    expect(() => same("tree-open")).toThrow();
  });
});

describe("the web state tree draws the pager's S on the same bound form", () => {
  const steps: [string, string[]][] = [
    ["state-open", []],
    ["state-j", ["j"]],
    ["state-jj", ["j", "j"]],
    ["state-l", ["l"]],
    ["state-j-in", ["j"]],
    ["state-h-parent", ["h"]],
    ["state-h-close", ["h"]],
    ["state-enter", ["Enter"]],
    ["state-G", ["G"]],
    ["state-gg", ["g", "g"]],
    ["state-zR", ["z", "R"]],
    ["state-zM", ["z", "M"]],
  ];

  it("row for row through the pager's keys", () => {
    render(<Tree roots={formNodes(forms.state)} mark={glyphs["pit.form.mark"]} />);
    for (const [name, keys] of steps) {
      press(keys);
      same(name);
    }
  });
});

describe("the web tree's find lands where the pager's / does", () => {
  const cases: [string, string][] = [
    ["king", "find-king"],
    ["rule", "find-rule"],
    ["branch", "find-branch"],
    ["k:name", "find-k-name"],
    ["lieutenant", "find-lieutenant"],
  ];
  for (const [query, name] of cases) {
    it("/" + query, () => {
      const head = readFileSync(dir + name + ".txt", "utf8").split("\n")[0]!;
      const [, at, of] = /^\/\S+ {2}(\d+)\/(\d+)$/.exec(head)!;
      const found = search(topology().roots, query, false);
      expect(found.steps.length).toBe(Number(of));
      if (Number(of) === 0) return;
      expect(found.best + 1).toBe(Number(at));
      const want = pager(name).rows.find((r) => r.cursor)!.text;
      const landed = found.rows.find((r) => r.id === found.steps[found.best])!;
      expect(want.startsWith(landed.leaf ? landed.label + ": " + landed.value : landed.label)).toBe(true);
    });
  }
});
