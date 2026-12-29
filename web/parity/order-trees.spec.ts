import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { fakeRpc, test, expect, type MockCore } from "./fixtures";

const require = createRequire(import.meta.url);
type Core = MockCore & { setRole(id: string, form: object): void };
const mock = require("../../examples/aria-mock.js") as { create(o: object): Core };
const origin = `http://127.0.0.1:${Number(process.env.ORDER_PORT ?? 4175)}`;

const INDEX = "@7e1a00000000000000000000000000f0";
const HOME = "@7e1a00000000000000000000000000f1";
const ONE = "#/tree/queue/" + encodeURIComponent(INDEX);
const entry = (n: number, more: object = {}) => ({ form: HOME, title: "Piece " + n, type: "WORK", state: "NEW", priority: "NEXT", asked_at: "2026-01-05T08:00:00Z", ...more });
const index = (issues: Record<string, object>) => ({ august_index: { spec: 1, owner: { name: "Mill Lead" }, issues } });
const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => ["p" + String(i).padStart(4, "0"), entry(i, { asked_at: new Date(1.7e12 + i * 1000).toISOString() })]));

const row = (page: Page, id: string) => page.locator(`.zr-tree-row[data-id="${id}"]`);
const top = async (page: Page, id: string) => (await row(page, id).boundingBox())!.y;

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws://127.0.0.1:" + new URL(origin).port + "; base-uri 'none'; form-action 'none'";

async function visit(page: Page, issues: Record<string, object>, hash = ""): Promise<{ core: Core; errors: string[] }> {
  const core = mock.create({ step: 1, roles: [{ id: INDEX, name: "august index Mill Lead", target: "", form: index(issues) }] });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await fakeRpc(page, core);
  await page.addInitScript(() => {
    (window as any).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => (window as any).__csp.push(e.violatedDirective + " " + e.blockedURI));
  });
  await page.route(origin + "/", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), "content-security-policy": CSP } });
  });
  await page.goto(`${origin}/${hash}`);
  await page.locator(".zr-tree-row").first().waitFor();
  await expect(page.locator(".zr-tv")).toHaveAttribute("data-standing", "live");
  return { core, errors };
}

test("the page opens on every queue, fits the screen and opens a node by tap and by address", async ({ page }) => {
  const long = "a-title-without-any-place-to-break-".repeat(4);
  const { errors } = await visit(page, { a: entry(1, { title: long }), b: entry(2, { parent: HOME + "#a" }) });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await row(page, "b").locator(".zr-ti-title").click();
  await expect(page).toHaveURL(/#\/tree\/queue\/all\/b$/);
  await expect(page.locator(".zr-td-title")).toHaveText("Piece 2");
  await page.reload();
  await expect(page.locator(".zr-td-title")).toHaveText("Piece 2");
  await expect(row(page, "b")).toHaveAttribute("data-picked", "");
  await expect(page.locator(".ord-nav", { hasText: "Map" })).toHaveJSProperty("href", origin + "/chart/");
  expect(await page.evaluate(() => (window as any).__csp)).toEqual([]);
  expect(errors).toEqual([]);
});

test("rows that come in above do not move the row the reader sees", async ({ page }) => {
  const issues = many(60);
  const { core } = await visit(page, issues, ONE);
  await row(page, "p0040").evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 200));
  await page.waitForTimeout(400);
  const before = await top(page, "p0040");
  core.setRole(INDEX, index({ ...issues, first: entry(99, { priority: "NOW" }) }));
  await expect(row(page, "first")).toHaveCount(1);
  await page.waitForTimeout(1200);
  expect(Math.abs((await top(page, "p0040")) - before)).toBeLessThanOrEqual(1);
});

test("5000 entries: drawn in part, counted in whole, and the last can be reached", async ({ page }) => {
  test.setTimeout(60000);
  await visit(page, many(5200), ONE);
  await expect(page.locator(".zr-tv-note")).toContainText("201 more are not shown");
  expect(await page.locator(".zr-tree-row").count()).toBeLessThan(400);
  await page.locator(".zr-tree").focus();
  await page.keyboard.press("End");
  await expect(row(page, "p4998")).toBeInViewport();
});

test("with reduced motion nothing grows in", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { core } = await visit(page, { a: entry(1) });
  core.setRole(INDEX, index({ a: entry(1), b: entry(2) }));
  await expect(row(page, "b")).toHaveAttribute("data-fresh", "new");
  expect(await row(page, "b").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
});

test("the picture draws the same nodes as cards, and unfolds and opens on a tap", async ({ page }) => {
  const issues = { ...many(70), kid: entry(99, { parent: HOME + "#p0003" }) };
  const { errors } = await visit(page, issues);
  await page.getByRole("button", { name: "Picture" }).click();
  await expect(page).toHaveURL(/as=picture$/);
  const card = (id: string) => page.locator(`.ordine-node[data-role="${id}"]`);
  await expect(page.locator(".ordine-node")).toHaveCount(1);
  await card("queue:" + INDEX).locator(".ordine-pick").click();
  await expect(page.locator(".ordine-node")).toHaveCount(71);
  await card("p0000").locator(".ordine-pick").click();
  await expect(page.locator(".zr-td-title")).toHaveText("Piece 0");
  expect(await page.evaluate(() => (window as any).__csp)).toEqual([]);
  expect(errors).toEqual([]);
});
