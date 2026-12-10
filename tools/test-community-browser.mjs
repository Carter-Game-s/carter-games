// Isolated two-user functional checks. Never point this script at a production database.
import fs from "node:fs";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { chromium } from "playwright";
const base = process.env.COMMUNITY_TEST_URL || "http://127.0.0.1:3190";
assert(
  ["127.0.0.1", "localhost"].includes(new URL(base).hostname),
  "Run destructive moderation checks only against isolated loopback staging.",
);
const key = fs
  .readFileSync(process.env.COMMUNITY_TEST_ADMIN_KEY_FILE, "utf8")
  .trim();
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.PW_BROWSER_PATH || undefined,
    args: ["--no-sandbox"],
  });
  try {
    for (const mobile of [false, true]) {
      const contexts = [];
      const pages = [];
      for (let i = 0; i < 2; i++) {
        const context = await browser.newContext({
          viewport: mobile
            ? { width: 390, height: 844 }
            : { width: 1366, height: 768 },
          isMobile: mobile,
          hasTouch: mobile,
        });
        contexts.push(context);
        await context.addInitScript(() =>
          localStorage.setItem("getmoremath-player-agreement", "1"),
        );
        const p = await context.newPage();
        pages.push(p);
        await p.goto(base + "/games", { waitUntil: "domcontentloaded" });
        await p
          .getByRole("button", { name: "Global Chat", exact: true })
          .click();
        await p.getByText(/^Chatting as /).waitFor();
      }
      const [a, b] = pages;
      const api = async (p, data, admin = false) => {
        const response = await p.request.post(base + "/api/player-chat", {
          headers: {
            origin: base,
            ...(admin ? { "x-player-moderator-key": key } : {}),
          },
          data,
        });
        return { status: response.status(), body: await response.json() };
      };
      const name =
        (mobile ? "Mobile" : "Desktop") + " " + Date.now().toString().slice(-6);
      let created = await api(a, { op: "room-create", name });
      assert.equal(created.status, 200);
      const room = created.body.room;
      // Reload only to refresh initial discovery; room switching itself must not reconnect or reload.
      for (const p of pages) {
        await p.reload();
        await p
          .getByRole("button", { name: "Global Chat", exact: true })
          .click();
        await p
          .getByLabel("Chat room", { exact: true })
          .locator(`option[value="${room.id}"]`)
          .waitFor({ state: "attached" });
      }
      let streams = 0,
        polls = 0;
      a.on("request", (r) => {
        if (r.url() === base + "/api/player-chat" && r.method() === "GET")
          streams++;
        if (r.url().includes("?room=")) polls++;
      });
      for (const p of pages)
        await p.getByLabel("Chat room", { exact: true }).selectOption(room.id);
      await a
        .getByLabel("Global chat message")
        .fill("Live isolated test " + name);
      const start = Date.now();
      await a.getByRole("button", { name: "Send", exact: true }).click();
      await b
        .getByText("Live isolated test " + name, { exact: true })
        .waitFor();
      console.log(JSON.stringify({ mobile, deliveryMs: Date.now() - start }));
      assert.equal(streams, 0, "room switch opened another SSE connection");
      await a.waitForTimeout(8500);
      assert.equal(polls, 1, "unexpected room polling");
      let overview = await api(
        a,
        {
          op: "admin",
          action: "restriction-issue",
          value: {
            kind: "pause",
            scope: "platform",
            reason: "Isolated browser pause verification",
            minutes: 15,
          },
        },
        true,
      );
      assert.equal(overview.status, 200);
      let restriction = overview.body.community.restrictions.find(
        (r) => r.reason === "Isolated browser pause verification",
      );
      for (const p of pages) {
        await p.getByText(/Isolated browser pause verification/).waitFor();
        assert(
          await p
            .getByRole("button", { name: "Send", exact: true })
            .isDisabled(),
        );
        const denied = await api(p, {
          op: "room-send",
          room: room.id,
          text: "Bypass request",
          nonce: crypto.randomUUID(),
        });
        assert.equal(denied.status, 400);
        assert.match(denied.body.error, /paused/);
      }
      await api(
        a,
        {
          op: "admin",
          action: "restriction-revoke",
          target: restriction.id,
          value: "Isolated test complete",
        },
        true,
      );
      await a.getByRole("button", { name: "Send", exact: true }).waitFor();
      await a
        .getByLabel("Global chat message")
        .fill("After revocation " + name);
      await a.getByRole("button", { name: "Send", exact: true }).click();
      await b.getByText("After revocation " + name, { exact: true }).waitFor();
      const username = "Test" + Date.now().toString().slice(-9);
      let registration = await api(a, {
        op: "register",
        username,
        password: "Staging-only password " + crypto.randomUUID(),
      });
      assert.equal(registration.status, 200);
      let oldCookie = (await contexts[0].cookies()).find(
        (c) => c.name === "player-chat-id",
      ).value;
      await api(a, { op: "logout" });
      assert.equal(
        (
          await a.request.get(base + "/api/player-chat?rooms=1", {
            headers: { cookie: "player-chat-id=" + oldCookie },
          })
        ).status(),
        403,
      );
      assert.equal(
        await b.locator("body").evaluate((e) => e.scrollWidth > innerWidth),
        false,
        "horizontal overflow",
      );
      console.log(
        mobile ? "mobile" : "desktop",
        "two-session room messaging, no polling, shared pause propagation/enforcement, revocation, session logout passed",
      );
      for (const c of contexts) await c.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
