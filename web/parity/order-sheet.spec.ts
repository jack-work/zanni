import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fakeRpc, test, expect, type MockCore } from "./fixtures";

type Entries = Record<string, Record<string, unknown>>;
interface Role {
  id: string;
  form: Record<string, unknown> & { queue?: Entries };
}

const read = (name: string) => JSON.parse(readFileSync(new URL("../test/fixtures/" + name, import.meta.url), "utf8"));
const mock = createRequire(import.meta.url)("../../examples/aria-mock.js") as { create(o: object): MockCore };
const fixture = read("order-queues.json") as { roles: Role[]; topology: Record<string, string> };
const { now, rows } = read("order-sheet.json") as { now: string; rows: { name: string; address: string[]; entries: Entries; steps: { expect: { title: string; hrefs: Record<string, string[]> } }[] }[] };

const origin = `http://127.0.0.1:${Number(process.env.ORDER_PORT ?? 4175)}`;
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self' ws://127.0.0.1:" + new URL(origin).port + "; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const WIDGET = "@c0de0101";

async function visit(page: import("@playwright/test").Page, hash: string, roles: Role[]): Promise<string[]> {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    (window as any).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => (window as any).__csp.push(e.violatedDirective + " " + e.blockedURI));
  });
  await page.clock.setFixedTime(new Date(now));
  await page.route(origin + "/", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), "content-security-policy": CSP } });
  });
  await fakeRpc(page, mock.create({ step: 120, pageBytes: 24000, roles, topology: fixture.topology }));
  await page.goto(`${origin}/${hash}`);
  return errors;
}

test.describe("the order page in a real browser", () => {
  test("hostile text of an old work order runs no script and breaks no policy", async ({ page }) => {
    const row = rows.find((r) => r.name.startsWith("hostile text"))!;
    const roles = structuredClone(fixture.roles);
    const widget = roles.find((r) => r.id === WIDGET)!;
    for (const [id, change] of Object.entries(row.entries)) widget.form.queue![id] = { ...widget.form.queue![id], ...change };
    const errors = await visit(page, "#/" + row.address.map(encodeURIComponent).join("/"), roles);
    const sheet = page.getByRole("dialog", { name: "Work order" });
    const want = row.steps[0]!.expect;
    await expect(sheet.locator(".ord-detail-title")).toHaveText(want.title);
    for (const [sel, hrefs] of Object.entries(want.hrefs)) await expect(sheet.locator(sel)).toHaveCount(hrefs.length);
    await expect(sheet.locator("img, script, iframe")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator(".com-canvas")).toBeVisible();
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
    expect(await page.evaluate(() => (window as any).__csp)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("an address of the old asks board opens the tree", async ({ page }) => {
    const errors = await visit(page, "#/asks/" + encodeURIComponent("queue:c0de0101:brisk-loader"), fixture.roles);
    await expect(page.locator(".com-canvas .ordine-node").first()).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
