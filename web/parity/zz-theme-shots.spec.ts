import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fakeRpc, newFakeAria, test, type MockCore } from "./fixtures";
import { store } from "./store";

const require = createRequire(import.meta.url);
const mock = require("../../examples/aria-mock.js") as { create(o: object): MockCore };
const fixture = JSON.parse(readFileSync(new URL("../test/fixtures/order-queues.json", import.meta.url), "utf8"));
const OUT = process.env.SHOT_DIR!;
const order = `http://127.0.0.1:${Number(process.env.ORDER_PORT ?? 4175)}`;
const csp = (port: string) => "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self' ws://127.0.0.1:" + port + "; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

for (const q of ["", "?theme=tree", "?theme=tree&scheme=light"]) {
  const tag = q ? q.replace(/[?=&]/g, "-").replace(/^-/, "") : "default";
  test(`fig web ${tag}`, async ({ page }, info) => {
    const core = mock.create({ step: 120, pageBytes: 24000 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await fakeRpc(page, core);
    await page.goto(`/${q}#/${store}/${core.ids.main}`);
    await page.locator(".fw[data-link='live']").waitFor();
    await page.waitForTimeout(1500);
    const look = await page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.scheme, getComputedStyle(document.body).backgroundColor]);
    console.log("fig", tag, info.project.name, JSON.stringify(look), errors.length);
    await page.screenshot({ path: `${OUT}/fig-${tag}-${info.project.name}.png` });
  });
  test(`order ${tag}`, async ({ page }, info) => {
    const core = mock.create({ step: 120, pageBytes: 24000, roles: fixture.roles, topology: fixture.topology });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.route(new RegExp("^" + order + "/(\\?.*)?$"), async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), "content-security-policy": csp(new URL(order).port) } });
    });
    await fakeRpc(page, core);
    await page.goto(`${order}/${q}`);
    await page.locator(".ord-status[data-link='live']").waitFor();
    await page.waitForTimeout(1500);
    const look = await page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.scheme, getComputedStyle(document.body).backgroundColor]);
    console.log("order", tag, info.project.name, JSON.stringify(look), errors.length);
    await page.screenshot({ path: `${OUT}/order-${tag}-${info.project.name}.png` });
  });
}

for (const q of ["", "?scheme=light", "?theme=registro"]) {
  const tag = q ? q.replace(/[?=&]/g, "-").replace(/^-/, "") : "default";
  test(`tree ${tag}`, async ({ page }, info) => {
    await page.goto(`http://127.0.0.1:4277/${q}`);
    await page.locator(".tree").waitFor();
    await page.waitForTimeout(1500);
    const look = await page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.scheme, getComputedStyle(document.body).backgroundColor]);
    console.log("tree", tag, info.project.name, JSON.stringify(look));
    await page.screenshot({ path: `${OUT}/tree-${tag}-${info.project.name}.png` });
  });
}

import { IssueStory, STORY_ROOTS } from "../test/support/issue-story";
const TQ = "?theme=tree&scheme=dark";
async function look(page: import("@playwright/test").Page) {
  return page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.scheme, getComputedStyle(document.body).backgroundColor]);
}
test("order issues tree dark", async ({ page }, info) => {
  const core = mock.create({ step: 1, history: 0 }) as MockCore & { setForm(id: string, root: object): void };
  const story = new IssueStory({ setForm: (id, root) => core.setForm(id, root) });
  for (let i = 0; i < 3; i++) story.next();
  await fakeRpc(page, core);
  await page.goto(`${order}/${TQ}&roots=${STORY_ROOTS}#/issues`);
  await page.locator(".ord-status[data-link='live']").waitFor();
  await page.locator(".oi-row").first().waitFor();
  await page.locator(".oi-row").first().click();
  await page.waitForTimeout(1200);
  console.log("issues", info.project.name, JSON.stringify(await look(page)), await page.locator(".oi-row").count());
  await page.screenshot({ path: `${OUT}/order-issues-tree-dark-${info.project.name}.png` });
});
test("order asks tree dark", async ({ page }, info) => {
  const roles = structuredClone(fixture.roles);
  const crown = roles.find((r: any) => r.id === "@c0de0001c0de0001c0de0001c0de0001");
  crown.form.comms = { pending: { "widget-keys": "Rotate the widget keys. Asked 11-18 09:xx.", "zanni-pick": "Pick A or B for zanni c0ffee4 (11-25 14:xx).", undated: "Say yes or no to the undated thing." } };
  const core = mock.create({ step: 120, pageBytes: 24000, roles, topology: fixture.topology });
  await page.clock.setFixedTime(new Date("2026-11-25T20:30:00Z"));
  await fakeRpc(page, core);
  await page.goto(`${order}/${TQ}`);
  await page.locator(".ord-status[data-link='live']").waitFor();
  await page.waitForTimeout(1500);
  console.log("asks", info.project.name, JSON.stringify(await look(page)), (await page.locator("main").innerText()).slice(0, 80).replace(/\n/g, " | "));
  await page.screenshot({ path: `${OUT}/order-asks-tree-dark-${info.project.name}.png` });
});
test("command map tree dark", async ({ page }, info) => {
  await page.goto("file://" + new URL("../../examples/ordine.html", import.meta.url).pathname);
  await page.evaluate(() => { document.documentElement.dataset.theme = "tree"; document.documentElement.dataset.scheme = "dark"; });
  await page.locator(".ordine-shell:not([hidden])").waitFor();
  await page.getByRole("button", { name: "Command map" }).click();
  await page.waitForTimeout(1200);
  console.log("map", info.project.name, JSON.stringify(await look(page)));
  await page.screenshot({ path: `${OUT}/order-map-tree-dark-${info.project.name}.png` });
});
