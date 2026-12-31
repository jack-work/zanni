import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium, webkit, expect } from "@playwright/test";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/volume-subtle-browser.json", import.meta.url)));
const root = fileURLToPath(new URL("../../", import.meta.url));
const bundle = process.argv[2];
assert.ok(bundle, "pass a synthetic figchat-shell bundle directory");
const server = spawn(process.execPath, [root + "test/figchat-server.js", bundle, "12"]);
server.stderr.pipe(process.stderr);
const lines = createInterface({ input: server.stdout });
const port = await new Promise((resolve, reject) => {
  lines.once("line", resolve);
  server.once("error", reject);
  server.once("exit", (code) => reject(new Error("mock endpoint exited " + code)));
});
const origin = "http://127.0.0.1:" + port;
const shots = process.env.VOLUME_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

try {
  const engine = process.argv[3];
  const setups = fixture.setups.filter((row) => !engine || row.engine === engine);
  assert.ok(setups.length, "no fixture setups for engine " + engine);
  for (const setup of setups) {
    const browser = await ({ chromium, webkit })[setup.engine].launch();
    try {
      const context = await browser.newContext({
        viewport: { width: setup.width, height: setup.height },
        isMobile: setup.touch,
        hasTouch: setup.touch,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const samples = fixture.audio.seconds * fixture.audio.sampleRate;
      const wav = Buffer.alloc(44 + samples * 2);
      wav.write("RIFF", 0);
      wav.writeUInt32LE(wav.length - 8, 4);
      wav.write("WAVEfmt ", 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(1, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(fixture.audio.sampleRate, 24);
      wav.writeUInt32LE(fixture.audio.sampleRate * 2, 28);
      wav.writeUInt16LE(2, 32);
      wav.writeUInt16LE(16, 34);
      wav.write("data", 36);
      wav.writeUInt32LE(samples * 2, 40);
      await page.route("**/audio/key/**", (route) => route.fulfill({
        contentType: "audio/wav", body: wav,
      }));
      const errors = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      const tap = (locator) => setup.touch ? locator.tap() : locator.click();
      if (setup.playback === "simulated-pcm") {
        await page.addInitScript({ content: readFileSync(root + "assets/voce/voce.js", "utf8") });
      }
      await page.goto(origin + "/chat/#/gluck/" + "c0ffee01".repeat(4));
      await page.locator(".nodi-prose[data-settled]").last().waitFor();
      if (setup.playback === "simulated-pcm") {
        console.log("LIMIT " + setup.name + ": " + fixture.simulated.reason);
        await page.evaluate((simulated) => {
          const player = window.voce.create(document, {
            compact: true,
            engine: {
              ctx: { currentTime: simulated.clock },
              running: () => true, busy: () => false,
              unlock() {}, claim() {}, release() {}, drop() {},
            },
          });
          document.querySelectorAll(".nodi-voice").item(
            document.querySelectorAll(".nodi-voice").length - 1,
          ).append(player.el);
          player.start(simulated.format);
          player.el.scrollIntoView({ block: "end" });
        }, fixture.simulated);
      } else {
        await tap(page.locator(".nodi-prose[data-settled] .nodi-text").last());
        await tap(page.getByRole("button", { name: "Read the reply aloud", exact: true }));
      }
      const player = page.locator(".voce-compact").last();
      const toggle = player.getByRole("button", { name: "Audio controls", exact: true });
      const panel = player.locator(".voce-popover");
      try {
        await expect(toggle).toBeVisible();
      } catch (error) {
        console.error(setup.name, errors, await page.locator(".fw-note").allTextContents());
        if (shots) await page.screenshot({ path: shots + "/" + setup.name + "-failure.png" });
        throw error;
      }
      await expect(panel).toBeHidden();
      await expect(player).toHaveAttribute("data-state", setup.active);
      const target = await toggle.boundingBox();
      assert.equal(target.width, fixture.expect.target);
      assert.equal(target.height, fixture.expect.target);
      const glyph = await toggle.evaluate((node) => {
        const { width, height, clipPath } = getComputedStyle(node, "::before");
        return { width: parseFloat(width), height: parseFloat(height), drawn: clipPath.startsWith("path(") };
      });
      assert.deepEqual(glyph, { width: fixture.expect.glyph, height: fixture.expect.glyph, drawn: true });
      if (shots) await page.screenshot({ path: shots + "/" + setup.name + "-closed.png" });
      for (const action of fixture.dismiss) {
        await tap(toggle);
        await expect(panel).toBeVisible();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        const rect = await panel.boundingBox();
        assert.ok(rect.x >= fixture.expect.edge && rect.x + rect.width <= setup.width);
        assert.ok(rect.y >= fixture.expect.edge && rect.y + rect.height <= setup.height);
        await expect.poll(() => player.evaluate((node) => {
          const sign = node.querySelector(".voce-toggle").getBoundingClientRect();
          const play = node.querySelector(".voce-play").getBoundingClientRect();
          const along = play.x - sign.right;
          return along >= 0 && along <= 8 && Math.abs(play.y - sign.y) <= 4;
        }), { message: "Pause lies beside the sign", timeout: 1000 }).toBe(true);
        const covered = await panel.evaluate((node) => {
          const box = node.getBoundingClientRect();
          const text = node.closest(".nodi-prose, .nodi-said, .nodi-voice")?.closest(".nodi-turn");
          const lines = [...(text ?? document).querySelectorAll(".nodi-text p, .nodi-text li")];
          return lines.filter((line) => {
            const at = line.getBoundingClientRect();
            return at.bottom > box.top + 1 && at.top < box.bottom - 1 && at.right > box.left && at.left < box.right;
          }).map((line) => line.textContent.trim().slice(0, 40));
        });
        assert.deepEqual(covered, [], "the open panel covers no line of the reply");
        const stop = panel.getByRole("button", { name: "Stop", exact: true }).last();
        const stopRect = await stop.boundingBox();
        assert.ok(stopRect.width >= fixture.expect.target && stopRect.height >= fixture.expect.target);
        if (shots && action === "same-tap") {
          await page.screenshot({ path: shots + "/" + setup.name + "-open.png" });
        }
        if (action === "same-tap") await tap(toggle);
        if (action === "outside") await tap(page.locator(".fw-h1"));
        if (action === "escape") await page.keyboard.press("Escape");
        await expect(panel).toBeHidden();
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expect(player).toHaveAttribute("data-state", setup.active);
        if (action === "escape") await expect(toggle).toBeFocused();
        console.log("ok " + setup.name + ": " + action + " hides, preserving " + setup.active + " state");
      }
      await toggle.focus();
      await page.keyboard.press("Enter");
      await expect(panel).toBeVisible();
      await tap(panel.getByRole("button", { name: "Stop", exact: true }).last());
      await expect(player).toHaveAttribute("data-state", setup.stopped);
      if (setup.playback === "stored") {
        await expect(panel.getByRole("slider", { name: "Position" })).toHaveValue(fixture.expect.position);
      }
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      assert.deepEqual(errors, []);
      console.log("ok " + setup.name + ": keyboard, geometry, explicit Stop, no page errors");
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
  lines.close();
}
