import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fakeRpc, test, expect, type MockCore } from "./fixtures";

const ANSWERS_ID = "@c0deab1ec0deab1ec0deab1ec0deab1e";

interface AnswersCore extends MockCore {
  forms: Record<string, any>;
  calls: { method: string; params: any }[];
  sets?: { id: string; keys: string[] }[];
  refused?: string[];
}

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

async function visit(page: import("@playwright/test").Page, hash: string, o: { writable?: string[]; answers?: Record<string, unknown>; roles?: Role[] } = {}): Promise<{ errors: string[]; core: AnswersCore }> {
  const forms = { [ANSWERS_ID]: { name: "asks-answers", ...(o.answers ? { answers: o.answers } : {}) } };
  const core = mock.create({ step: 120, pageBytes: 24000, roles: o.roles ?? roles(), topology: fixture.topology, forms, writable: o.writable ?? [ANSWERS_ID] }) as AnswersCore;
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && !(shooting && SHOT_STYLE.test(m.text())) && errors.push(m.text()));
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
  return { errors, core };
}

const ask = (page: import("@playwright/test").Page, id: string) => page.locator(`.ord-ask[data-ask="${id}"]`);

const SHOT_STYLE = /^Refused to apply a stylesheet/;
let shooting = false;

async function shot(page: import("@playwright/test").Page, o: { path: string; fullPage?: boolean }): Promise<void> {
  const before = await page.evaluate(() => ((window as any).__csp ?? []).length);
  shooting = true;
  try {
    await page.screenshot(o);
    await page.evaluate((n) => {
      const seen: string[] | undefined = (window as any).__csp;
      if (seen) seen.splice(n, seen.length - n, ...seen.slice(n).filter((r) => !/^style-src(-elem)? inline$/.test(r)));
    }, before);
  } finally {
    shooting = false;
  }
}

test.describe("the asks board against the fake endpoint", () => {
  test("lists every ask for the boss oldest first, age loud, and opens one on a tap", async ({ page }, info) => {
    const { errors } = await visit(page, "#/asks");
    const rows = page.locator(".ord-ask");
    await expect(rows).toHaveCount(4);
    const keys = askId("pending", CROWN, "widget-keys");
    const seam = askId("queue", WIDGET, "c0de-seam");
    await expect(rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-ask")))).resolves.toEqual([keys, seam, askId("pending", CROWN, "zanni-pick"), askId("pending", CROWN, "undated")]);
    await expect(ask(page, keys).locator("[data-field=age]")).toHaveText("about 7d");
    await expect(ask(page, keys).locator("[data-field=age]")).toHaveAttribute("data-approx", "true");
    await expect(ask(page, keys).locator("[data-field=age]")).toHaveCSS("border-top-style", "dashed");
    await expect(ask(page, seam).locator("[data-field=age]")).not.toHaveAttribute("data-approx");
    await expect(ask(page, keys)).toHaveAttribute("data-tone", "weeks");
    await expect(ask(page, seam).locator("[data-field=age]")).toHaveText("2d");
    await expect(ask(page, askId("pending", CROWN, "undated")).locator("[data-field=age]")).toHaveText("?");
    await expect(page.locator("[data-field=count]")).toHaveText(" (4)");
    await expect(page.locator(".ord-ask-body")).toHaveCount(0);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await shot(page, { path: `test-results/order-asks-${info.project.name}-list.png`, fullPage: true });

    await ask(page, seam).locator(".ord-ask-head").click();
    await expect(page).toHaveURL(new RegExp("#/asks/" + encodeURIComponent(seam).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"));
    const body = ask(page, seam).locator("[data-field=detail]");
    await expect(body.locator(".ord-ask-context")).toHaveText("Design closed. Build on zanni lane/c0de-seam deadbeef7.");
    await expect(body.locator("[data-field=links] a").last()).toHaveAttribute("href", KEEL + "zanni/diff/deadbeef7");
    await expect(body.locator("[data-field=answer] button")).toHaveCount(4);
    for (const c of ["yes", "no", "later"]) await expect(body.locator(`[data-choice=${c}]`)).toBeEnabled();
    await expect(body.locator("[data-choice=other]")).toBeDisabled();
    await shot(page, { path: `test-results/order-asks-${info.project.name}-open.png`, fullPage: true });

    await ask(page, keys).locator(".ord-ask-head").click();
    await expect(page.locator(".ord-ask-body")).toHaveCount(1);
    await expect(ask(page, keys).locator("[data-field=links] a")).toHaveAttribute("href", KEEL + "captains-log-entries/blob/master/2026/11/18/c0de-keys.md");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => (window as any).__csp)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("home is the board, and an ask's queue link opens its entry in a sheet over it", async ({ page }) => {
    const { errors } = await visit(page, "");
    await expect(page.locator(".ord-ask")).toHaveCount(4);
    await expect(page.locator("[data-field=asks-link]")).toHaveText("Asks 4");
    await expect(page.locator(".ord-nav", { hasText: "Work orders" })).toHaveCount(0);
    const seam = askId("queue", WIDGET, "c0de-seam");
    await ask(page, seam).locator(".ord-ask-head").click();
    await ask(page, seam).getByRole("link", { name: "queue c0de0101 / c0de-seam" }).click();
    await expect(page).toHaveURL(origin + "/#/" + encodeURIComponent(CROWN) + "/" + encodeURIComponent(WIDGET) + "/c0de-seam");
    const sheet = page.getByRole("dialog", { name: "Work order" });
    await expect(sheet.locator('.ord-detail[data-entry="c0de-seam"]')).toBeVisible();
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator(".ord-ask")).toHaveCount(4);
    expect(errors).toEqual([]);
  });
});

const sheetRows = JSON.parse(readFileSync(new URL("../test/fixtures/order-sheet.json", import.meta.url), "utf8")) as { rows: { name: string; address: string[]; entries: Record<string, Record<string, unknown>>; steps: { expect: { title: string; hrefs: Record<string, string[]> } }[] }[] };

test.describe("the entry sheet in a real browser", () => {
  test("hostile entry text runs no script and breaks no policy", async ({ page }) => {
    const row = sheetRows.rows.find((r) => r.name.startsWith("hostile text"))!;
    const out = roles();
    const widget = out.find((r) => r.id === WIDGET)!;
    for (const [id, change] of Object.entries(row.entries)) widget.form.queue![id] = { ...widget.form.queue![id], ...change };
    const { errors } = await visit(page, "#/" + row.address.map(encodeURIComponent).join("/"), { roles: out });
    const sheet = page.getByRole("dialog", { name: "Work order" });
    const want = row.steps[0]!.expect;
    await expect(sheet.locator(".ord-detail-title")).toHaveText(want.title);
    for (const [sel, hrefs] of Object.entries(want.hrefs)) await expect(sheet.locator(sel)).toHaveCount(hrefs.length);
    await expect(sheet.locator("img, script, iframe")).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
    expect(await page.evaluate(() => (window as any).__csp)).toEqual([]);
    expect(errors).toEqual([]);
  });
});

const SEAM_TEXT = JSON.stringify([WIDGET, "queue", "c0de-seam", ["Go on lanes L1-L3.", "Design closed. Build on zanni lane/c0de-seam deadbeef7."]]);
const sha = (t: string): string => createHash("sha256").update(t).digest("hex");
const SEAM_PATH = ["answers", WIDGET.slice(1), "queue", "c0de-seam"];
const seamAnswer = (core: AnswersCore) => SEAM_PATH.reduce((v: any, k) => v?.[k], core.forms[ANSWERS_ID]);
const sets = (core: AnswersCore) => core.calls.filter((c) => c.method === "figaro.set");

test.describe("answering an ask against the fake endpoint", () => {
  test("a tap writes one answer to the answers form and shows it back", async ({ page }) => {
    const { core, errors } = await visit(page, "#/asks/" + encodeURIComponent(askId("queue", WIDGET, "c0de-seam")));
    const row = ask(page, askId("queue", WIDGET, "c0de-seam"));
    const box = row.locator("[data-field=answer]");
    await box.locator("[data-field=note]").fill("Start with L1.");
    await box.locator("[data-choice=other]").click();
    await expect(box).toHaveAttribute("data-state", "written");
    await expect(box.locator("[data-field=answer-state]")).toContainText("Written: Other");
    await expect(row.locator("[data-field=who]")).toContainText("answered");
    await expect(box.locator("[data-choice=other]")).toHaveAttribute("aria-pressed", "true");
    const stored = seamAnswer(core);
    expect(stored).toMatchObject({ choice: "other", note: "Start with L1.", ask_sha256: sha(SEAM_TEXT), by: "boss" });
    expect(new Date(stored.at).toISOString()).toBe(stored.at);
    expect(sets(core).map((c) => c.params.figaro_id)).toEqual([ANSWERS_ID]);
    expect(core.calls.filter((c) => c.method === "figaro.follow").map((c) => c.params.figaro_id)).toContain("@asks-answers");
    expect(core.sets!.flatMap((s) => s.keys).every((k) => k.startsWith("answers."))).toBe(true);
    expect(core.forms[ANSWERS_ID].name).toBe("asks-answers");
    expect(errors).toEqual([]);
  });

  test("a refused write says why, leaves the page usable and is not retried", async ({ page }) => {
    const { core, errors } = await visit(page, "#/asks/" + encodeURIComponent(askId("queue", WIDGET, "c0de-seam")), { writable: [] });
    const box = ask(page, askId("queue", WIDGET, "c0de-seam")).locator("[data-field=answer]");
    await box.locator("[data-choice=yes]").click();
    await expect(box).toHaveAttribute("data-state", "refused");
    await expect(box.locator("[data-field=answer-state]")).toContainText("denied to this principal");
    await expect(box.locator("[data-choice=yes]")).toBeEnabled();
    await page.waitForTimeout(1500);
    expect(sets(core)).toHaveLength(1);
    expect(core.refused).toEqual([ANSWERS_ID]);
    await ask(page, askId("pending", CROWN, "undated")).locator(".ord-ask-head").click();
    await expect(ask(page, askId("pending", CROWN, "undated")).locator("[data-field=answer]")).toHaveAttribute("data-state", "none");
    expect(errors.filter((e) => !/denied/.test(e))).toEqual([]);
  });

  test("an answer already on the form waits for the King, and goes stale when the ask changes", async ({ page }) => {
    const at = "2026-11-25T18:00:00.000Z";
    const answers = { [WIDGET.slice(1)]: { queue: { "c0de-seam": { choice: "yes", note: "", at, ask_sha256: sha(SEAM_TEXT), by: "boss" } } }, [CROWN.slice(1)]: { pending: { "widget-keys": { choice: "no", note: "", at, ask_sha256: sha("an older text"), by: "boss" } } } };
    await visit(page, "#/asks", { answers });
    await expect(ask(page, askId("queue", WIDGET, "c0de-seam"))).toHaveAttribute("data-answer", "waiting");
    await expect(ask(page, askId("pending", CROWN, "widget-keys"))).toHaveAttribute("data-answer", "stale");
    await expect(ask(page, askId("pending", CROWN, "zanni-pick"))).toHaveAttribute("data-answer", "none");
    await ask(page, askId("queue", WIDGET, "c0de-seam")).locator(".ord-ask-head").click();
    await expect(ask(page, askId("queue", WIDGET, "c0de-seam")).locator("[data-field=answer-state]")).toContainText("waiting for the King to fold");
    await ask(page, askId("pending", CROWN, "widget-keys")).locator(".ord-ask-head").click();
    await expect(ask(page, askId("pending", CROWN, "widget-keys")).locator("[data-field=answer-state]")).toContainText("to an earlier text");
  });
});
