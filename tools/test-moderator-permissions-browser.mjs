import { chromium } from "playwright";
import { readFile, realpath } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const origin = process.env.COMMUNITY_TEST_URL || "http://127.0.0.1:3190";
assert(
  ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname),
  "Capability tests require isolated loopback staging.",
);
const file = await realpath(
  process.env.COMMUNITY_TEST_DB || "/tmp/carter-community-stage.sqlite",
);
assert(
  file.startsWith("/tmp/carter-community-stage"),
  "Never modify a production database for tests.",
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
    const options = {
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1400, height: 1000 },
      isMobile: mobile,
      hasTouch: mobile,
    };
    const staff = await browser.newContext(options),
      owner = await browser.newContext(options),
      target = await browser.newContext();
    for (const context of [staff, owner])
      await context.addInitScript(() =>
        localStorage.setItem("getmoremath-player-agreement", "1"),
      );
    const call = (ctx, action, targetId, value, root = false) =>
      ctx.request.post(origin + "/api/player-chat", {
        headers: { origin, ...(root ? { "X-Player-Moderator-Key": key } : {}) },
        data: { op: "admin", action, target: targetId, value },
      });
    for (const context of [staff, target])
      assert.equal(
        (
          await context.request.post(origin + "/api/player-chat", {
            headers: { origin },
            data: { op: "session", version: "1" },
          })
        ).status(),
        200,
      );
    const staffName = "Reviewer" + randomUUID().slice(0, 7);
    assert.equal(
      (
        await staff.request.post(origin + "/api/player-chat", {
          headers: { origin },
          data: {
            op: "register",
            username: staffName,
            password: randomUUID() + randomUUID(),
          },
        })
      ).status(),
      200,
    );
    const targetSession = await target.request.post(
        origin + "/api/player-chat",
        { headers: { origin }, data: { op: "session", version: "1" } },
      ),
      targetName = (await targetSession.json()).name;
    const roster = (
      await (await call(owner, undefined, undefined, undefined, true)).json()
    ).players;
    const staffId = roster.find((p) => p.name === staffName).id,
      targetId = roster.find((p) => p.name === targetName).id;
    assert.equal(
      (
        await call(
          owner,
          "community-role",
          staffId,
          "community_moderator",
          true,
        )
      ).status(),
      200,
    );
    const protocol = await owner.request.get(
      origin + "/api/player-chat?capability-health=1",
    );
    assert.equal((await protocol.json()).protocol, "moderator-capabilities-v1");
    // This is an isolated fixture setup, not the production activation helper.
    const fixture = new DatabaseSync(file);
    fixture
      .prepare(
        "UPDATE community_moderation_meta SET value=1 WHERE key='permission-management-ready'",
      )
      .run();
    fixture.close();
    const adminPage = await owner.newPage(),
      staffPage = await staff.newPage();
    adminPage.on("dialog", (d) => d.accept());
    await adminPage.goto(origin + "/settings/moderation", {
      waitUntil: "domcontentloaded",
    });
    await adminPage.getByLabel("Moderator key", { exact: true }).fill(key);
    await adminPage
      .getByRole("button", { name: "Sign in", exact: true })
      .click();
    await adminPage
      .getByRole("button", { name: "Permissions", exact: true })
      .click();
    await adminPage
      .getByLabel("Moderator name prefix or exact ID", { exact: true })
      .fill(staffName);
    await adminPage
      .getByRole("button", { name: "Search moderators", exact: true })
      .click();
    await adminPage
      .getByRole("button", {
        name: "Permissions for " + staffName,
        exact: true,
      })
      .click();
    const editor = adminPage.getByRole("complementary", {
      name: "Moderator capability details",
    });
    async function decision(cap, value) {
      await editor
        .getByRole("combobox", { name: /^Moderator capability/ })
        .selectOption(cap);
      await editor
        .getByRole("combobox", { name: /^Capability decision/ })
        .selectOption(value);
      await editor
        .getByLabel("Permission change reason", { exact: true })
        .fill("Authorized isolated staging capability review.");
      const pendingResponse = adminPage.waitForResponse(
        (response) =>
          response.url().endsWith("/api/player-chat") &&
          response.request().postDataJSON()?.action ===
            "moderator-permission-set",
      );
      await editor
        .getByRole("button", { name: "Save moderator permission", exact: true })
        .click();
      assert.equal((await pendingResponse).status(), 200);
      await adminPage
        .getByText("Permission saved and enforced on subsequent requests.", {
          exact: true,
        })
        .waitFor();
    }
    await decision("users.warn", "deny");
    await staffPage.goto(origin + "/settings/moderation", {
      waitUntil: "domcontentloaded",
    });
    await staffPage
      .getByRole("button", {
        name: "Continue as community moderator",
        exact: true,
      })
      .click();
    await staffPage
      .getByRole("button", { name: "Players", exact: true })
      .click();
    assert.equal(
      await staffPage
        .getByRole("button", { name: "Permissions", exact: true })
        .count(),
      0,
    );
    await staffPage
      .getByRole("button", { name: new RegExp("^" + targetName + " ") })
      .click();
    await staffPage
      .getByLabel("Warning or note", { exact: true })
      .fill("A permitted note after warning capability was denied.");
    assert(
      await staffPage
        .getByRole("button", { name: "Send private warning", exact: true })
        .isDisabled(),
    );
    assert(
      !(await staffPage
        .getByRole("button", { name: "Save internal note", exact: true })
        .isDisabled()),
    );
    await staffPage
      .getByRole("button", { name: "Save internal note", exact: true })
      .click();
    await staffPage
      .getByText("Internal note saved.", { exact: true })
      .waitFor();
    assert.equal(
      (
        await call(
          staff,
          "warn",
          targetId,
          "Forged warning despite the server denial",
        )
      ).status(),
      403,
    );
    assert.equal(
      (
        await call(staff, "moderator-permission-set", undefined, {
          user: staffId,
          permission: "users.warn",
          allowed: true,
          reason: "Self grants must remain denied.",
        })
      ).status(),
      403,
    );
    await decision("dashboard", "deny");
    await staffPage
      .getByRole("button", { name: "Refresh", exact: true })
      .click();
    await staffPage
      .getByRole("heading", { name: "Moderator sign-in", exact: true })
      .waitFor();
    assert.equal(
      (
        await call(
          staff,
          "note",
          targetId,
          "Dashboard denial blocks all moderation",
        )
      ).status(),
      403,
    );
    await decision("dashboard", "default");
    await staffPage
      .getByRole("button", {
        name: "Continue as community moderator",
        exact: true,
      })
      .click();
    await staffPage
      .getByRole("button", { name: "Players", exact: true })
      .waitFor();
    const retained = (await (await call(staff)).json()).viewerPermissions;
    assert(!retained.includes("users.warn"));
    assert(retained.includes("users.note"));
    await decision("users.warn", "default");
    assert.equal(
      (
        await call(
          staff,
          "warn",
          targetId,
          "Authorized warning after explicit capability restoration",
        )
      ).status(),
      200,
    );
    assert.equal(
      (await call(owner, "community-role", staffId, "player", true)).status(),
      200,
    );
    assert.equal((await call(staff, undefined)).status(), 403);
    assert(
      await adminPage.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    console.log(
      mobile ? "mobile" : "desktop",
      "root capability editor, disabled unauthorized controls, direct API denial, allowed notes, dashboard revocation, independent restoration, self-grant denial, demotion and responsive layout PASSED",
    );
    await staff.close();
    await owner.close();
    await target.close();
  }
} finally {
  await browser.close();
}
