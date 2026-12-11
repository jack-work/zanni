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
