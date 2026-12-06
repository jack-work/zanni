import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fakeRpc, test, expect, type MockCore } from "./fixtures";

const require = createRequire(import.meta.url);
const mock = require("../../examples/aria-mock.js") as { create(o: object): MockCore };
const fixture = JSON.parse(readFileSync(new URL("../test/fixtures/order-queues.json", import.meta.url), "utf8")) as { roles: Role[]; topology: Record<string, string> };

interface Role {
  id: string;
  name: string;
  target: string;
  form: Record<string, unknown> & { queue?: Record<string, Record<string, unknown>> };
}

const origin = `http://127.0.0.1:${Number(process.env.ORDER_PORT ?? 4175)}`;
const NOW = "2026-11-25T20:30:00Z";
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self' ws://127.0.0.1:" + new URL(origin).port + "; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const BOSS = "gluck";
const KEEL = "https://keel.kelliher.info/_keel/jack-";
const askId = (kind: string, form: string, key: string): string => kind + ":" + form.replace(/^@/, "") + ":" + key;
const CROWN = "@c0de0001c0de0001c0de0001c0de0001";
const WIDGET = "@c0de0101";

function roles(): Role[] {
  const out = structuredClone(fixture.roles);
  const crown = out.find((r) => r.id === CROWN)!;
  crown.form.comms = {
    pending: {
      "widget-keys": "Rotate the widget keys. Asked 11-18 09:xx; the plan is ~/.captains-log/2026/11/18/c0de-keys.md.",
      "zanni-pick": "Pick A or B for zanni c0ffee4 (11-25 14:xx).",
      undated: "Say yes or no to the undated thing.",
    },
    decisions: { settled: "Already answered." },
  };
  const widget = out.find((r) => r.id === WIDGET)!;
  widget.form.queue!["c0de-seam"] = {
    id: "c0de-seam",
    kind: "work",
    title: "Seamless widgets",
    state: "blocked",
    state_at: "2026-11-23T10:00:00Z",
    attention: BOSS,
    owner: "Widget Engineer",
    blocked_on: "Go on lanes L1-L3.",
    detail: "Design closed. Build on zanni lane/c0de-seam deadbeef7.",
  };
  return out;
}

async function visit(page: import("@playwright/test").Page, hash: string): Promise<string[]> {
  const core = mock.create({ step: 120, pageBytes: 24000, roles: roles(), topology: fixture.topology });
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    (window as any).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => (window as any).__csp.push(e.violatedDirective + " " + e.blockedURI));
  });
  await page.clock.setFixedTime(new Date(NOW));
  await page.route(origin + "/", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), "content-security-policy": CSP } });
  });
  await fakeRpc(page, core);
  await page.goto(`${origin}/${hash}`);
  await page.locator(".ord-status[data-link='live']").waitFor();
  return errors;
}

const ask = (page: import("@playwright/test").Page, id: string) => page.locator(`.ord-ask[data-ask="${id}"]`);

test.describe("the asks board against the fake door", () => {
  test("lists every ask for the boss oldest first, age loud, and opens one on a tap", async ({ page }, info) => {
    const errors = await visit(page, "#/asks");
    const rows = page.locator(".ord-ask");
    await expect(rows).toHaveCount(4);
    const keys = askId("pending", CROWN, "widget-keys");
    const seam = askId("queue", WIDGET, "c0de-seam");
    await expect(rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-ask")))).resolves.toEqual([keys, seam, askId("pending", CROWN, "zanni-pick"), askId("pending", CROWN, "undated")]);
    await expect(ask(page, keys).locator("[data-field=age]")).toHaveText("~7d");
    await expect(ask(page, keys)).toHaveAttribute("data-tone", "weeks");
    await expect(ask(page, seam).locator("[data-field=age]")).toHaveText("2d");
    await expect(ask(page, askId("pending", CROWN, "undated")).locator("[data-field=age]")).toHaveText("?");
    await expect(page.locator("[data-field=count]")).toHaveText(" (4)");
    await expect(page.locator(".ord-ask-body")).toHaveCount(0);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/order-asks-${info.project.name}-list.png`, fullPage: true });

    await ask(page, seam).locator(".ord-ask-head").click();
    await expect(page).toHaveURL(new RegExp("#/asks/" + encodeURIComponent(seam).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"));
    const body = ask(page, seam).locator("[data-field=detail]");
    await expect(body.locator(".ord-ask-context")).toHaveText("Design closed. Build on zanni lane/c0de-seam deadbeef7.");
    await expect(body.locator("[data-field=links] a").last()).toHaveAttribute("href", KEEL + "zanni/diff/deadbeef7");
    await expect(body.locator("[data-field=answer] button")).toHaveCount(3);
    for (const b of await body.locator("[data-field=answer] button").all()) await expect(b).toBeDisabled();
    await page.screenshot({ path: `test-results/order-asks-${info.project.name}-open.png`, fullPage: true });

    await ask(page, keys).locator(".ord-ask-head").click();
    await expect(page.locator(".ord-ask-body")).toHaveCount(1);
    await expect(ask(page, keys).locator("[data-field=links] a")).toHaveAttribute("href", KEEL + "captains-log-entries/blob/master/2026/11/18/c0de-keys.md");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => (window as any).__csp)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("the work orders page links to the board with its count", async ({ page }) => {
    await visit(page, "");
    const link = page.locator("[data-field=asks-link]");
    await expect(link).toHaveText("Asks 4");
    await link.click();
    await expect(page.locator(".ord-ask")).toHaveCount(4);
    await page.locator(".ord-nav", { hasText: "Work orders" }).click();
    await expect(page.locator("[data-node]").first()).toBeVisible();
  });
});
