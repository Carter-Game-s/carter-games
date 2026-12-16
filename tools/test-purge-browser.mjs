// Destructive checks are confined to an isolated loopback staging database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
const origin = process.env.COMMUNITY_TEST_URL || "http://127.0.0.1:3190";
assert(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
const key = (
  await readFile(
    process.env.COMMUNITY_TEST_ADMIN_KEY_FILE ||
      "/tmp/carter-community-stage-key",
    "utf8",
  )
).trim();
const browser = await chromium.launch({
  executablePath: process.env.PW_BROWSER_PATH,
  args: ["--no-sandbox"],
});
try {
  for (const mobile of [false, true]) {
    const context = await browser.newContext({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1366, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
    });
    try {
      await context.addInitScript(() =>
        localStorage.setItem("getmoremath-player-agreement", "1"),
      );
      const player = await context.newPage();
      await player.goto(origin + "/games", { waitUntil: "domcontentloaded" });
      await player
        .getByRole("button", { name: "Global Chat", exact: true })
        .click();
      await player.getByText(/^Chatting as /).waitFor();
      const message = "Purge fixture " + randomUUID();
      const send = await context.request.post(origin + "/api/player-chat", {
        headers: { origin },
        data: { op: "send", text: message, nonce: randomUUID() },
      });
      assert.equal(send.status(), 200);
      await player.getByText(message, { exact: true }).waitFor();
      const timestamp = player.locator("article").filter({ hasText: message }).locator("time");
      const visibleTime = await timestamp.textContent();
      const instant = new Date(await timestamp.getAttribute("datetime"));
      const expected = new Intl.DateTimeFormat("en-US", {
        year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
      }).format(instant);
      assert.equal(visibleTime, expected, "Message must display date and time.");
      const panel = await context.newPage();
      await panel.goto(origin + "/settings/moderation", {
        waitUntil: "domcontentloaded",
      });
      await panel.getByLabel("Moderator key", { exact: true }).fill(key);
      await panel.getByRole("button", { name: "Sign in", exact: true }).click();
      await panel
        .getByRole("button", { name: "Purge Chat", exact: true })
        .click();
      await panel.getByLabel("Last messages (optional, 1–5000)").fill("1");
      const date = new Date(Date.now() - 60000);
      date.setSeconds(0, 0);
      const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
      await panel.getByLabel("From (local time, optional)").fill(local);
      await panel
        .getByLabel("Reason (at least 12 characters)")
        .fill("Isolated staging purge verification");
      await panel
        .getByRole("button", { name: "Preview purge", exact: true })
        .click();
      await panel
        .getByRole("status")
        .filter({ hasText: "Preview: 1 messages match" })
        .waitFor();
      panel.once("dialog", (d) => d.dismiss());
      await panel
        .getByRole("button", { name: "Confirm purge", exact: true })
        .click();
      assert.equal(await player.getByText(message, { exact: true }).count(), 1);
      panel.once("dialog", (d) => d.accept());
      await panel
        .getByRole("button", { name: "Confirm purge", exact: true })
        .click();
      await panel
        .getByRole("status")
        .filter({ hasText: "Purged 1 messages" })
        .waitFor();
      await player
        .getByText(message, { exact: true })
        .waitFor({ state: "detached" });
      await player.reload({ waitUntil: "domcontentloaded" });
      await player
        .getByRole("button", { name: "Global Chat", exact: true })
        .click();
      await player.getByText(/^Chatting as /).waitFor();
      assert.equal(await player.getByText(message, { exact: true }).count(), 0);
      console.log(
        mobile ? "mobile" : "desktop",
        "preview/date/confirm cancellation/live removal/reconnect history PASS",
      );
    } finally {
      await context.close();
    }
  }
} catch (e) {
  throw new Error(
    (e instanceof Error ? e.message : String(e)).replaceAll(key, "[redacted]"),
  );
} finally {
  await browser.close();
}
