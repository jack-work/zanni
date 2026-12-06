import { createRequire } from "node:module";
import type { CDPSession } from "@playwright/test";
import { fakeRpc, test, expect, type MockCore } from "./fixtures";
import { makeOrchard, makeWideIssue } from "./issue-orchard";

const require = createRequire(import.meta.url);
const mock = require("../../examples/aria-mock.js") as { create(o: object): MockCore & { setForm(id: string, root: object): void } };
const origin = `http://127.0.0.1:${Number(process.env.ORDER_PORT ?? 4175)}`;

const ISSUES = 500;
const ROOTS = 40;
const LEVELS = 5;

async function metric(cdp: CDPSession, name: string): Promise<number> {
  const { metrics } = await cdp.send("Performance.getMetrics");
  return metrics.find((m) => m.name === name)?.value ?? 0;
}

test("a forest of 500 issues, 5 levels and 40 roots: first paint, follow cost and memory", async ({ page, browserName }, info) => {
  test.skip(browserName !== "chromium" || info.project.name !== "desktop1280", "measured once, in desktop Chromium");
  const orchard = makeOrchard({ issues: ISSUES, roots: ROOTS, levels: LEVELS });
  const core = mock.create({ step: 1, forms: orchard.forms });
  await fakeRpc(page, core);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");

  const start = Date.now();
  await page.goto(`${origin}/?roots=${orchard.roots}#/issues/${encodeURIComponent(orchard.deepest)}`);
  await page.locator(".oi-row").first().waitFor();
  const firstRow = Date.now() - start;
  await page.getByRole("button", { name: "expand all" }).click();
  await expect(page.locator('[data-field="total"]')).toHaveText(ISSUES + " issues", { timeout: 60000 });
  await expect(page.locator('.oi-row[data-problem="loading"]')).toHaveCount(0, { timeout: 60000 });
  const whole = Date.now() - start;

  const leaf = page.locator(`.oi-row[data-key="${orchard.deepest}"]`);
  await expect(leaf).not.toHaveAttribute("data-problem", "loading");
  const scriptBefore = await metric(cdp, "ScriptDuration");
  const taskBefore = await metric(cdp, "TaskDuration");
  const turns: number[] = [];
  const base = orchard.forms[orchard.deepest] as { praxis: Record<string, unknown> };
  const ROUNDS = 10;
  for (let i = 0; i < ROUNDS; i++) {
    const status = i % 2 === 0 ? "pr-open" : "in-progress";
    const t0 = Date.now();
    core.setForm(orchard.deepest, { ...base, praxis: { ...base.praxis, status } });
    await expect(leaf).toHaveAttribute("data-status", status);
    turns.push(Date.now() - t0);
  }
  const scriptPerUpdate = ((await metric(cdp, "ScriptDuration")) - scriptBefore) / ROUNDS;
  const taskPerUpdate = ((await metric(cdp, "TaskDuration")) - taskBefore) / ROUNDS;

  await cdp.send("HeapProfiler.collectGarbage");
  const heap = await cdp.send("Runtime.getHeapUsage");
  const nodes = await metric(cdp, "Nodes");
  turns.sort((a, b) => a - b);
  const numbers = {
    first_row_ms: firstRow,
    all_rows_ms: whole,
    follow_p50_ms: turns[Math.floor(ROUNDS / 2)]!,
    follow_max_ms: turns[ROUNDS - 1]!,
    follow_script_ms: Math.round(scriptPerUpdate * 1000 * 10) / 10,
    follow_task_ms: Math.round(taskPerUpdate * 1000 * 10) / 10,
    heap_mb: Math.round((heap.usedSize / 1048576) * 10) / 10,
    dom_nodes: nodes,
  };
  console.log("order-issues-scale " + JSON.stringify(numbers));
  info.annotations.push({ type: "numbers", description: JSON.stringify(numbers) });

  expect(whole).toBeLessThan(20000);
  expect(numbers.follow_task_ms).toBeLessThan(500);
  expect(numbers.heap_mb).toBeLessThan(150);
});

const WIDE = 100_000;

test("one issue with 100000 pieces: first paint, rows drawn, reads and memory", async ({ page, browserName }, info) => {
  test.skip(browserName !== "chromium" || info.project.name !== "desktop1280", "measured once, in desktop Chromium");
  test.setTimeout(240000);
  const wide = makeWideIssue(WIDE);
  const core = mock.create({ step: 1, forms: wide.forms });
  await fakeRpc(page, core);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");

  const start = Date.now();
  await page.goto(`${origin}/?roots=${wide.roots}#/issues`);
  await page.locator(".oi-row").first().waitFor({ timeout: 180000 });
  const firstRow = Date.now() - start;
  const settled = await expect(page.locator('.oi-row[data-problem="loading"]'))
    .toHaveCount(0, { timeout: 180000 })
    .then(() => Date.now() - start)
    .catch(() => -1);

  await cdp.send("HeapProfiler.collectGarbage");
  const heap = await cdp.send("Runtime.getHeapUsage");
  const numbers = {
    first_row_ms: firstRow,
    settled_ms: settled,
    rows_drawn: await page.locator(".oi-row").count(),
    form_reads: new Set((core as unknown as { calls: { method: string; params: { figaro_id?: string } }[] }).calls.filter((c) => c.method === "figaro.form").map((c) => c.params.figaro_id)).size,
    heap_mb: Math.round((heap.usedSize / 1048576) * 10) / 10,
    dom_nodes: await metric(cdp, "Nodes"),
  };
  console.log("order-issues-wide " + JSON.stringify(numbers));
  info.annotations.push({ type: "numbers", description: JSON.stringify(numbers) });
  expect(numbers.rows_drawn).toBeLessThan(2000);
});
