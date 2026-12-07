import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fakeRpc, test, expect, type MockCore } from "./fixtures";

const ANSWERS_FORM = /export const ANSWERS_FORM = "(@[0-9a-f]+)"/.exec(readFileSync(new URL("../src/order/answers.ts", import.meta.url), "utf8"))![1]!;
const BOSS = /export const BOSS = "([a-z]+)"/.exec(readFileSync(new URL("../src/order/board.ts", import.meta.url), "utf8"))![1]!;

interface AnswersCore extends MockCore {
  forms: Record<string, any>;
  calls: { method: string; params: any }[];
}

interface Role {
  id: string;
  form: Record<string, unknown> & { queue?: Record<string, Record<string, unknown>> };
}

const require = createRequire(import.meta.url);
const mock = require("../../examples/aria-mock.js") as { create(o: object): MockCore };
const fixture = JSON.parse(readFileSync(new URL("../test/fixtures/order-queues.json", import.meta.url), "utf8")) as { roles: Role[]; topology: Record<string, string> };

const origin = `http://127.0.0.1:${Number(process.env.ASKS_PORT ?? 4176)}`;
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws://127.0.0.1:" + new URL(origin).port + "; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const CROWN = "@c0de0001c0de0001c0de0001c0de0001";
const WIDGET = "@c0de0101";
const PICK = "pending:" + CROWN.slice(1) + ":zanni-pick";

function roles(): Role[] {
  const out = structuredClone(fixture.roles);
  out.find((r) => r.id === CROWN)!.form.comms = { pending: { "zanni-pick": "Pick A or B for zanni c0ffee4 (11-25 14:xx)." } };
  out.find((r) => r.id === WIDGET)!.form.queue!["c0de-seam"] = { id: "c0de-seam", kind: "work", title: "Seamless widgets", state: "blocked", attention: BOSS, blocked_on: "Go on lanes L1-L3.", detail: "Design closed." };
  return out;
}

async function visit(page: import("@playwright/test").Page, hash: string, denied: Record<string, string> = {}, header = true) {
  const core = mock.create({ step: 120, pageBytes: 24000, roles: roles(), topology: fixture.topology, forms: { [ANSWERS_FORM]: { name: "asks-answers" } }, writable: [ANSWERS_FORM], denied }) as AnswersCore;
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => requests.push(r.url()));
  page.on("response", (r) => r.status() >= 400 && errors.push(r.status() + " " + r.url()));
  await page.addInitScript(() => ((window as any).__native = window.WebSocket));
  await fakeRpc(page, core);
  await page.addInitScript(() => {
    (window as any).__csp = [];
    (window as any).__dials = [];
    const Socket = window.WebSocket;
    window.WebSocket = class extends Socket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        (window as any).__dials.push(this.url);
      }
    };
    document.addEventListener("securitypolicyviolation", (e) => (window as any).__csp.push(e.violatedDirective + " " + e.blockedURI));
  });
  if (header)
    await page.route(origin + "/asks/", async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), "content-security-policy": CSP } });
    });
  await page.goto(`${origin}/asks/${hash}`);
  const rpc = () => page.evaluate(() => [...new Set((window as any).__dials as string[])]);
  return { core, errors, requests, rpc };
}

test.describe("the asks board on its own page under /asks/", () => {
  test("loads every asset under /asks/, dials /asks/rpc, lists the asks and writes an answer", async ({ page }, info) => {
    const { core, errors, requests, rpc } = await visit(page, "");
    await page.locator(".ord-status[data-link='live']").waitFor();
    await expect(page.locator(".ord-ask")).toHaveCount(2);
    await expect(page.locator("h1")).toContainText("Asks for you");
    expect(requests.filter((u) => u.startsWith("http")).every((u) => u.startsWith(origin + "/asks/"))).toBe(true);
    expect(await rpc()).toEqual([origin.replace(/^http/, "ws") + "/asks/rpc"]);
    await expect(page.locator(".ord-nav", { hasText: "Work orders" })).toHaveJSProperty("href", origin + "/#/");

    await page.locator(`.ord-ask[data-ask="${PICK}"] .ord-ask-head`).click();
    await expect(page).toHaveURL(origin + "/asks/#/asks/" + encodeURIComponent(PICK));
    const box = page.locator(`.ord-ask[data-ask="${PICK}"] [data-field=answer]`);
    await box.locator("[data-choice=yes]").click();
    await expect(box).toHaveAttribute("data-state", "written");
    expect(core.forms[ANSWERS_FORM].answers[CROWN.slice(1)].pending["zanni-pick"]).toMatchObject({ choice: "yes", by: "boss" });
    await expect(page.locator(`.ord-ask[data-ask^="queue:"] [data-field=who]`)).toBeVisible();
    expect(await page.evaluate(() => (window as any).__csp), "read before the screenshot, whose caret style WebKit reports as inline").toEqual([]);
    expect(errors).toEqual([]);
    await page.screenshot({ path: `test-results/asks-route-${info.project.name}.png`, fullPage: true });
  });

  test("the page's own policy holds without the edge's header: it dials /asks/rpc and nothing elsewhere", async ({ page }) => {
    const { errors, rpc } = await visit(page, "", {}, false);
    await page.locator(".ord-status[data-link='live']").waitFor();
    await expect(page.locator(".ord-ask")).toHaveCount(2);
    expect(await rpc()).toEqual([origin.replace(/^http/, "ws") + "/asks/rpc"]);
    expect(await page.evaluate(() => (window as any).__csp)).toEqual([]);
    expect(errors).toEqual([]);
    await page.evaluate((own) => [own, own.replace("127.0.0.1", "127.0.0.2")].forEach((u) => {
          try {
            new (window as any).__native(u);
          } catch {}
        }), origin.replace(/^http/, "ws") + "/asks/probe");
    await expect.poll(() => page.evaluate(() => (window as any).__csp.join("\n"))).toMatch(/connect-src.*127\.0\.0\.2/);
    expect((await page.evaluate(() => (window as any).__csp as string[])).filter((v) => !v.includes("127.0.0.2")), "a socket on the page's own host passes connect-src 'self'").toEqual([]);
  });

  test("the bare /asks redirects to /asks/", async ({ page }) => {
    await visit(page, "");
    await page.goto(origin + "/asks");
    await expect(page).toHaveURL(origin + "/asks/");
    await expect(page.locator("h1")).toContainText("Asks for you");
  });

  test("a queue form the gateway will not read is named with the reason", async ({ page }) => {
    await visit(page, "", { [WIDGET]: "figaro: form " + WIDGET + " denied to this principal" });
    const note = page.locator("[data-field=unread]");
    await expect(note).toContainText("Could not read c0de0101 (closed to you: ");
    await expect(note).toContainText("denied to this principal");
    await expect(note).toContainText("asks there are missing");
    await expect(page.locator(`.ord-ask[data-ask="${PICK}"]`)).toBeVisible();
  });

  test("a roster the gateway will not read says so instead of an empty board", async ({ page }) => {
    await visit(page, "", { "@arias": "figaro: form @arias denied to this principal" });
    const note = page.locator("[data-field=roster-unread]");
    await expect(note).toContainText("Could not read the roster of forms");
    await expect(note).toContainText("denied");
    await expect(page.locator("[data-field=empty]")).toHaveCount(0);
    await expect(page.locator(".ord-ask")).toHaveCount(0);
  });
});
