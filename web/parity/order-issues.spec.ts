import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";

const origin = `http://127.0.0.1:${Number(process.env.ORDER_PORT ?? 4175)}`;
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self' ws://127.0.0.1:" + new URL(origin).port + "; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const form = (n: number): string => "@7e1a" + String(n).padStart(28, "0");
const row = (page: Page, key: string) => page.locator(`.oi-row[data-key="${key}"]`);
const rows = (page: Page) => page.locator(".oi-row");
const step = (page: Page) => page.locator('[data-field="demo"]');

async function visit(page: Page, search: string, hash = "#/issues"): Promise<string[]> {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    (window as any).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => (window as any).__csp.push(e.violatedDirective + " " + e.blockedURI));
  });
  await page.route(origin + "/", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), "content-security-policy": CSP } });
  });
  await page.goto(`${origin}/${search}${hash}`);
  await page.locator(".ord-status[data-link='live']").waitFor();
  await rows(page).first().waitFor();
  return errors;
}

test("the demo grows the tree live: a split shows pending pieces, creation makes them real", async ({ page }) => {
  const errors = await visit(page, "?demo=paused");
  await expect(rows(page)).toHaveCount(5);
  await expect(step(page)).toContainText("Demo data, invented");

  await step(page).locator('[data-demo="next"]').click();
  await expect(rows(page)).toHaveCount(8);
  await expect(page.locator('.oi-row[data-kind="pending"]')).toHaveCount(3);
  await expect(row(page, form(100))).toHaveAttribute("aria-expanded", "true");

  await step(page).locator('[data-demo="next"]').click();
  await expect(page.locator('.oi-row[data-kind="pending"]')).toHaveCount(2);
  await expect(row(page, form(101))).toHaveAttribute("data-status", "claimed");

  await step(page).locator('[data-demo="next"]').click();
  await expect(page.locator('.oi-row[data-kind="pending"]')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(8);

  await step(page).locator('[data-demo="next"]').click();
  await expect(row(page, form(101))).toHaveAttribute("data-status", "in-progress");

  expect(await page.evaluate(() => (window as any).__csp)).toEqual([]);
  expect(errors).toEqual([]);
});

test("expand, select and the detail panel", async ({ page }) => {
  await visit(page, "?demo=paused");
  const twist = row(page, form(201)).locator(".oi-twist");
  await expect(twist).toBeDisabled();
  await row(page, form(202)).click();
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(form(202)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"));
  const detail = page.locator('[data-field="detail"]');
  await expect(detail).toBeVisible();
  await expect(detail.locator(".og-title")).toHaveText("Mill the pressing run");
  await expect(detail.locator('[data-field="status"]')).toContainText("pr-open");
  await expect(detail.locator('[data-field="prs"]')).toContainText("#41");
  await expect(detail.locator('[data-field="assignee"]')).toContainText("ant-3");
});

test("a folded branch opens from its twisty and by the arrow keys", async ({ page }) => {
  await visit(page, "?demo=paused");
  for (let i = 0; i < 12; i++) await step(page).locator('[data-demo="next"]').click();
  await expect(row(page, form(102))).toHaveAttribute("aria-expanded", "false");
  await expect(row(page, form(104))).toHaveCount(0);
  await row(page, form(102)).locator(".oi-twist").click();
  await expect(row(page, form(104))).toBeVisible();
  await row(page, form(102)).locator(".oi-twist").click();
  await expect(row(page, form(104))).toHaveCount(0);

  await row(page, form(100)).focus();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, form(101))).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, form(102))).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(row(page, form(104))).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(row(page, form(104))).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(row(page, form(102))).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(row(page, form(104))).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-field="detail"] .og-title')).toHaveText("Order the saplings");
  await expect(row(page, form(104))).toBeVisible();
});

test("a deep link opens the node with its branch open", async ({ page }) => {
  await visit(page, "?demo=paused", "#/issues/" + encodeURIComponent(form(202)));
  await expect(row(page, form(202))).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('[data-field="detail"] .og-title')).toHaveText("Mill the pressing run");
});

test("the demo plays on its own and the page does not scroll sideways", async ({ page }) => {
  await visit(page, "?demo");
  await expect.poll(async () => Number(await step(page).getAttribute("data-step")), { timeout: 15000 }).toBeGreaterThanOrEqual(2);
  await expect(rows(page).first()).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
});

test("a missing form is named in the tree and under the toolbar", async ({ page }) => {
  await visit(page, "?demo=paused");
  for (let i = 0; i < 7; i++) await step(page).locator('[data-demo="next"]').click();
  await expect(row(page, form(299))).toHaveAttribute("data-problem", /gone|unreadable/);
  await expect(page.locator('[data-field="problems"]')).toContainText("not shown in full");
});
