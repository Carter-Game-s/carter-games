import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const origin = process.env.COMMUNITY_TEST_URL || "http://127.0.0.1:3190";
assert(
  ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname),
  "Destructive admin tests require isolated loopback staging.",
);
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
    const owner = await browser.newContext(),
      admin = await browser.newContext({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1400, height: 1000 },
        isMobile: mobile,
        hasTouch: mobile,
      });
    const call = (context, data, keyValue = "") =>
      context.request.post(origin + "/api/player-chat", {
        headers: { origin, "X-Player-Moderator-Key": keyValue },
        data,
      });
    assert.equal(
      (await call(owner, { op: "session", version: "1" })).status(),
      200,
    );
    const name = "Review " + randomUUID().slice(0, 8);
    const created = await call(owner, {
      op: "room-create",
      name,
      settings: {
        visibility: "private",
        description: "Isolated administrator browser workflow",
      },
    });
    assert.equal(created.status(), 200);
    const room = (await created.json()).room;
    await admin.addInitScript(() =>
      localStorage.setItem("getmoremath-player-agreement", "1"),
    );
    const page = await admin.newPage();
    page.on("dialog", (d) => d.accept());
    await page.goto(origin + "/settings/moderation", {
      waitUntil: "domcontentloaded",
    });
    await page.getByLabel("Moderator key", { exact: true }).fill(key);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Rooms", exact: true }).click();
    await page
      .getByRole("button", { name: "Inspect " + name, exact: true })
      .click();
    const inspector = page.getByRole("complementary", {
      name: "Administrator room inspector",
    });
    await inspector
      .getByText("Room information & controls", { exact: true })
      .click();
    await inspector
      .getByLabel("Room action reason", { exact: true })
      .fill("Human-reviewed isolated staging moderation workflow.");
    await inspector
      .getByRole("button", { name: "Pause room for 15 minutes", exact: true })
      .click();
    await inspector
      .getByRole("button", { name: "Revoke room restriction", exact: true })
      .waitFor();
    const blocked = await call(owner, {
      op: "room-send",
      room: room.id,
      text: "Direct API must not bypass a private room pause",
      nonce: randomUUID(),
    });
    assert.equal(blocked.status(), 400);
    assert.match((await blocked.json()).error, /paused/);
    await inspector
      .getByRole("button", { name: "Revoke room restriction", exact: true })
      .click();
    await inspector
      .getByText("No active room restrictions.", { exact: true })
      .waitFor();
    assert.equal(
      (
        await call(owner, {
          op: "room-send",
          room: room.id,
          text: "The independently scoped room pause is revoked",
          nonce: randomUUID(),
        })
      ).status(),
      200,
    );
    assert.equal(
      await inspector
        .getByRole("button", { name: "Join room", exact: true })
        .count(),
      0,
    );
    assert.equal(
      await inspector
        .getByRole("button", { name: "Create invitation", exact: true })
        .count(),
      0,
    );
    const review = inspector.getByRole("region", {
      name: "Room message review",
    });
    assert.equal(
      await review
        .getByRole("button", { name: "Review room messages", exact: true })
        .isDisabled(),
      true,
    );
    assert.equal(
      await review
        .getByText("The independently scoped room pause is revoked", {
          exact: true,
        })
        .count(),
      0,
    );
    await review
      .getByLabel("Message review reason", { exact: true })
      .fill("Authorized review of isolated reported room messages.");
    await review
      .getByRole("button", { name: "Review room messages", exact: true })
      .click();
    await review
      .getByText("The independently scoped room pause is revoked", {
        exact: true,
      })
      .waitFor();
    await review
      .getByRole("checkbox", { name: /Select reviewed message/ })
      .check();
    await review
      .getByRole("button", {
        name: "Remove selected room messages",
        exact: true,
      })
      .click();
    await review
      .getByText("Selected room messages removed; evidence retained.", {
        exact: true,
      })
      .waitFor();
    await review.getByText("Removed from chat", { exact: true }).waitFor();
    assert.equal(
      (
        await (
          await owner.request.get(origin + "/api/player-chat?room=" + room.id)
        ).json()
      ).messages.length,
      0,
    );
    assert.equal(
      await review
        .getByRole("checkbox", { name: /Select reviewed message/ })
        .isDisabled(),
      true,
    );
    await review
      .getByRole("button", { name: "Close message review", exact: true })
      .click();
    assert.equal(
      await review
        .getByText("The independently scoped room pause is revoked", {
          exact: true,
        })
        .count(),
      0,
    );
    await page.getByRole("button", { name: "Audit Logs", exact: true }).click();
    await page
      .getByLabel("Action prefix, exact actor or target ID", { exact: true })
      .fill("room-");
    await page
      .getByRole("button", { name: "Search / refresh", exact: true })
      .click();
    await page
      .getByRole("list", { name: "Community audit events" })
      .getByRole("heading", { name: "room inspected", exact: true })
      .first()
      .waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    assert.deepEqual(
      (await page.getByRole("alert").allTextContents()).filter((t) => t.trim()),
      [],
    );
    const outsider = await browser.newContext();
    assert.equal(
      (
        await call(outsider, {
          op: "admin",
          action: "admin-room-messages",
          target: room.id,
          value: { reason: "Unauthorized private evidence request" },
        })
      ).status(),
      403,
    );
    await outsider.close();
    const cleanup = await call(owner, {
      op: "room-manage",
      room: room.id,
      action: "delete",
      settings: {
        reason: "Remove only the isolated staging test room from discovery.",
      },
    });
    assert.equal(cleanup.status(), 200);
    console.log(
      mobile ? "mobile" : "desktop",
      "private room inspection, reason-gated message evidence, scoped removal, hidden evidence labels, close/privacy, pause/revoke/direct-send checks, audited actions/filtering, outsider denial and responsive layout PASSED",
    );
    await owner.close();
    await admin.close();
  }
} finally {
  await browser.close();
}
