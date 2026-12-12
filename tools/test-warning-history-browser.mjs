// Real issue/clear/read workflows use only isolated loopback fixture accounts.
import assert from "node:assert/strict";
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
      }),
      admin = await browser.newContext({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1366, height: 900 },
        isMobile: mobile,
        hasTouch: mobile,
      });
    try {
      for (const item of [context, admin])
        await item.addInitScript(() =>
          localStorage.setItem("getmoremath-player-agreement", "1"),
        );
      const page = await context.newPage();
      await page.goto(origin + "/games", { waitUntil: "domcontentloaded" });
      await page
        .getByRole("button", { name: "Global Chat", exact: true })
        .click();
      await page.getByText(/^Chatting as /).waitFor();
      const call = async (ctx, data, root = false) => {
        const response = await ctx.request.post(origin + "/api/player-chat", {
          headers: {
            origin,
            ...(root ? { "X-Player-Moderator-Key": key } : {}),
          },
          data,
        });
        assert.equal(response.status(), 200);
        return response.json();
      };
      const room = (
        await call(context, {
          op: "room-create",
          name: "Warn " + Date.now().toString().slice(-9),
          settings: { visibility: "private" },
        })
      ).room;
      const id = room.owner;
      const first = "Retained first private notice " + Date.now(),
        second =
          "Retained second notice <img src=x onerror=window.__warningXss=true>";
      await call(
        admin,
        { op: "admin", action: "warn", target: id, value: first },
        true,
      );
      await call(
        admin,
        { op: "admin", action: "warn", target: id, value: second },
        true,
      );
      await page
        .getByRole("button", { name: "Chat options", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Warning history", exact: true })
        .click();
      const history = page.getByRole("region", {
        name: "Warning history",
        exact: true,
      });
      await history.getByText(first, { exact: true }).waitFor();
      await history.getByText(second, { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.__warningXss), undefined);
      const response = await context.request.get(
        origin + "/api/player-chat?my-warnings=1",
      );
      assert.equal(response.status(), 200);
      const own = await response.json();
      assert.equal(own.warnings.length, 2);
      assert(!JSON.stringify(own).includes('"actor"'));
      const panel = await admin.newPage();
      await panel.goto(origin + "/settings/moderation", {
        waitUntil: "domcontentloaded",
      });
      await panel.getByLabel("Moderator key", { exact: true }).fill(key);
      await panel.getByRole("button", { name: "Sign in", exact: true }).click();
      await panel.getByRole("button", { name: "Players", exact: true }).click();
      await panel
        .getByRole("button")
        .filter({ has: panel.locator("small").filter({ hasText: id }) })
        .click();
      await panel
        .getByRole("button", { name: "Review warning history", exact: true })
        .click();
      const review = panel.getByRole("region", {
        name: "Warning history",
        exact: true,
      });
      await review.getByText(first, { exact: true }).waitFor();
      await panel
        .getByRole("button", { name: "Clear warning", exact: true })
        .click();
      await review.getByText("Cleared warning", { exact: true }).waitFor();
      await history
        .getByRole("button", { name: "Refresh warning history", exact: true })
        .click();
      await history.getByText("Cleared warning", { exact: true }).waitFor();
      await history.getByText(first, { exact: true }).waitFor();
      await call(
        admin,
        { op: "admin", action: "ban", target: id, value: 5 },
        true,
      );
      assert.equal(
        (
          await context.request.get(origin + "/api/player-chat?my-warnings=1")
        ).status(),
        200,
      );
      assert.equal(
        (
          await context.request.get(origin + "/api/player-chat?rooms=1")
        ).status(),
        403,
      );
      await call(admin, { op: "admin", action: "unban", target: id }, true);
      await page
        .getByRole("button", { name: "Close warning history", exact: true })
        .click();
      assert.equal(await history.count(), 0);
      for (const p of [page, panel])
        assert.equal(
          await p.evaluate(
            () => document.documentElement.scrollWidth > innerWidth + 1,
          ),
          false,
        );
      await call(context, {
        op: "room-manage",
        room: room.id,
        action: "delete",
        settings: { reason: "Clean up isolated warning-history fixture room" },
      });
      console.log(
        mobile ? "mobile" : "desktop",
        "real notices retained, player/admin history, explicit authorized review, clear preserves evidence, XSS-safe text, banned self-history without community bypass, close/privacy and responsive layout PASSED",
      );
    } finally {
      await context.close();
      await admin.close();
    }
  }
} finally {
  await browser.close();
}
