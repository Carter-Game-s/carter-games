import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const origin = process.env.COMMUNITY_TEST_URL || "http://127.0.0.1:3190";
assert(
  ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname),
  "Identity tests require isolated loopback staging.",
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
    const context = await browser.newContext({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1400, height: 1000 },
      isMobile: mobile,
      hasTouch: mobile,
    });
    await context.addInitScript(() =>
      localStorage.setItem("getmoremath-player-agreement", "1"),
    );
    const call = (ctx, data, root = false) =>
      ctx.request.post(origin + "/api/player-chat", {
        headers: { origin, ...(root ? { "X-Player-Moderator-Key": key } : {}) },
        data,
      });
    assert.equal(
      (await call(context, { op: "session", version: "1" })).status(),
      200,
    );
    const login = "Login" + randomUUID().slice(0, 8),
      password = randomUUID() + randomUUID();
    assert.equal(
      (
        await call(context, { op: "register", username: login, password })
      ).status(),
      200,
    );
    const page = await context.newPage();
    await page.goto(origin + "/games", { waitUntil: "domcontentloaded" });
    await page
      .getByRole("button", { name: "Global Chat", exact: true })
      .click();
    await page.getByText(/^Chatting as /).waitFor();
    const alias = "Alias" + randomUUID().slice(0, 8);
    const input = page.getByRole("textbox", {
      name: "Global chat message",
      exact: true,
    });
    await input.fill("/username " + alias);
    await input.press("Enter");
    await page
      .getByText("Your display name is " + alias + ".", { exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "Chat options", exact: true })
      .click();
    await page.getByRole("button", { name: /^Account.*saved/ }).click();
    const panel = page.getByRole("region", {
      name: "Player account",
      exact: true,
    });
    await panel.getByText(login, { exact: true }).waitFor();
    assert.equal(
      (await (await call(context, { op: "session", version: "1" })).json())
        .loginName,
      login,
    );
    const second = await browser.newContext();
    const signed = await call(second, {
      op: "login",
      username: login,
      password,
    });
    assert.equal(signed.status(), 200);
    assert.equal((await signed.json()).name, alias);
    const reset = await call(context, { op: "name", name: "reset" });
    assert.equal(reset.status(), 200);
    const anonymous = (await reset.json()).name;
    assert.match(anonymous, /^Anonymous\d+$/);
    assert.equal(
      (await call(second, { op: "login", username: login, password })).status(),
      200,
    );
    const session = await (
      await call(second, { op: "session", version: "1" })
    ).json();
    assert.equal(session.loginName, login);
    assert.equal(session.name, anonymous);
    const outsider = await browser.newContext();
    assert.equal(
      (await call(outsider, { op: "session", version: "1" })).status(),
      200,
    );
    assert.equal(
      (await call(outsider, { op: "name", name: login })).status(),
      400,
    );
    const admin = await browser.newContext();
    const mod = await admin.newPage();
    await admin.addInitScript(() =>
      localStorage.setItem("getmoremath-player-agreement", "1"),
    );
    await mod.goto(origin + "/settings/moderation", {
      waitUntil: "domcontentloaded",
    });
    await mod.getByLabel("Moderator key", { exact: true }).fill(key);
    await mod.getByRole("button", { name: "Sign in", exact: true }).click();
    await mod
      .getByRole("button", { name: "Relationships", exact: true })
      .click();
    await mod
      .getByLabel("Account name or stable ID", { exact: true })
      .fill(alias);
    await mod
      .getByRole("button", { name: "Find accounts", exact: true })
      .click();
    const results = mod.getByRole("list", { name: "Account search results" });
    await results.getByRole("button", { name: anonymous, exact: true }).click();
    const details = mod.getByRole("complementary", {
      name: "Relationship details",
      exact: true,
    });
    await details.getByText(/recent changes/).click();
    await details.getByText(new RegExp("^" + alias + " ·")).waitFor();
    const search = await call(
      admin,
      { op: "admin", action: "relationship-search", value: { query: alias } },
      true,
    );
    assert.equal(search.status(), 200);
    const found = (await search.json()).accounts.find(
      (a) => a.name === anonymous,
    );
    assert(found);
    assert(found.previousNames.some((n) => n.name === login));
    const promoted = await call(
      admin,
      {
        op: "admin",
        action: "community-role",
        target: found.id,
        value: "community_moderator",
      },
      true,
    );
    assert.equal(promoted.status(), 200);
    const promotedRow = (await promoted.json()).players.find(
      (p) => p.id === found.id,
    );
    assert.equal(promotedRow.username, login);
    assert.equal(promotedRow.moderatorName, anonymous);
    const denied = await call(outsider, {
      op: "admin",
      action: "relationship-account",
      target: found.id,
    });
    assert.equal(denied.status(), 403);
    assert(
      await mod.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    console.log(
      mobile ? "mobile" : "desktop",
      "display rename/reset, unchanged sign-in across separate sessions, owner login-name display, reserved-name protection, privileged retained-name search/profile and outsider denial PASSED",
    );
    await context.close();
    await second.close();
    await outsider.close();
    await admin.close();
  }
} finally {
  await browser.close();
}
