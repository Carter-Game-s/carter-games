// Cross-origin cookie/storage checks use isolated staging accounts only.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
const old = "http://127.0.0.1:3190",
  fresh = "http://localhost:3190";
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
      acceptDownloads: true,
    });
    try {
      await context.addInitScript(() =>
        localStorage.setItem("getmoremath-player-agreement", "1"),
      );
      const call = async (origin, data) => {
        const response = await context.request.post(
          origin + "/api/player-chat",
          { headers: { origin }, data },
        );
        assert.equal(response.status(), 200);
        return response.json();
      };
      await call(old, { op: "session", version: "1" });
      const username = "Move" + randomUUID().slice(0, 8),
        password = randomUUID() + randomUUID();
      await call(old, { op: "register", username, password });
      const room = (
        await call(old, {
          op: "room-create",
          name: "Move " + randomUUID().slice(0, 8),
          settings: { visibility: "private" },
        })
      ).room;
      const page = await context.newPage();
      page.on("dialog", (d) => d.accept());
      await page.goto(old + "/migration-recovery", {
        waitUntil: "domcontentloaded",
      });
      await page.evaluate(() => {
        localStorage.setItem(
          "orbit:game:2048:save",
          JSON.stringify({ board: [2, 2, ...Array(14).fill(0)], score: 128 }),
        );
        localStorage.setItem(
          "orbit:media-watchlist",
          JSON.stringify(["night-of-the-living-dead"]),
        );
        localStorage.setItem(
          "orbit:conversations",
          JSON.stringify({ version: 1, items: [] }),
        );
      });
      const downloaded = page.waitForEvent("download");
      await page
        .getByRole("button", { name: "Export device data", exact: true })
        .click();
      const file = await (await downloaded).path();
      assert(file);
      const second = await context.newPage();
      second.on("dialog", (d) => d.accept());
      assert.equal(
        (
          await context.request.get(fresh + "/api/player-chat?rooms=1")
        ).status(),
        403,
        "Old host-only cookie must not cross origins.",
      );
      await second.goto(fresh + "/migration-recovery", {
        waitUntil: "domcontentloaded",
      });
      assert.equal(
        await second.evaluate(() =>
          localStorage.getItem("orbit:game:2048:save"),
        ),
        null,
      );
      await second
        .getByLabel("Import device data", { exact: true })
        .setInputFiles(file);
      await second
        .getByRole("button", { name: "Restore device data", exact: true })
        .click();
      await second
        .getByRole("status")
        .filter({ hasText: /Restored/ })
        .waitFor();
      const restored = await second.evaluate(() =>
        JSON.parse(localStorage.getItem("orbit:game:2048:save")),
      );
      assert.equal(restored.score, 128);
      const signed = await call(fresh, { op: "login", username, password });
      assert.equal(signed.loginName, username);
      const info = await context.request.get(
        fresh + "/api/player-chat?info=" + room.id,
      );
      assert.equal(info.status(), 200);
      assert.equal((await info.json()).info.room.owner, room.owner);
      await second.goto(fresh + "/games/2048", {
        waitUntil: "domcontentloaded",
      });
      await second.getByLabel("2048 board", { exact: true }).waitFor();
      await second
        .getByRole("button", { name: "Move left", exact: true })
        .click();
      assert.equal(await second.locator(".tile-grid .tile").count(), 16);
      assert.equal(
        await page.evaluate(
          () => JSON.parse(localStorage.getItem("orbit:game:2048:save")).score,
        ),
        128,
        "Original saves must remain intact.",
      );
      for (const p of [page, second])
        assert.equal(
          await p.evaluate(
            () => document.documentElement.scrollWidth > innerWidth + 1,
          ),
          false,
        );
      await call(fresh, {
        op: "room-manage",
        room: room.id,
        action: "delete",
        settings: { reason: "Clean up only isolated domain migration fixture" },
      });
      console.log(
        mobile ? "mobile" : "desktop",
        "actual cross-origin download/import, playable restored game, retained original data, cookie separation, existing-login reauthentication and unchanged room identity PASSED",
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
