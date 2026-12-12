// Destructive room checks use an isolated loopback database, never live conversations.
import assert from "node:assert/strict";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
const upstream = process.env.COMMUNITY_TEST_URL || "http://127.0.0.1:3190";
assert(
  ["127.0.0.1", "localhost"].includes(new URL(upstream).hostname),
  "Use isolated loopback staging.",
);
// A loopback-only transport proxy can terminate a real SSE connection. Chromium's
// offline toggle alone does not reliably interrupt an already-open event stream.
let blockedCookie = "";
const streams = new Map();
const proxy = http.createServer((request, response) => {
  const cookie = request.headers.cookie || "";
  const stream = new URL(request.url, upstream).searchParams.has("protocol");
  if (stream && blockedCookie && cookie.includes(blockedCookie)) {
    response.writeHead(503);
    response.end();
    return;
  }
  const forward = http.request(
    new URL(request.url, upstream),
    { method: request.method, headers: request.headers },
    (incoming) => {
      response.writeHead(incoming.statusCode, incoming.headers);
      incoming.pipe(response);
    },
  );
  forward.on("error", () => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  response.on("close", () => {
    forward.destroy();
    streams.delete(response);
  });
  if (stream) streams.set(response, { cookie, forward });
  request.pipe(forward);
});
await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + proxy.address().port;
const browser = await chromium.launch({
  executablePath: process.env.PW_BROWSER_PATH || undefined,
  args: ["--no-sandbox"],
});
try {
  for (const mobile of [false, true]) {
    const contexts = [],
      pages = [];
    try {
      for (let i = 0; i < 3; i++) {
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
        const page = await context.newPage();
        pages.push(page);
        page.on("dialog", (d) =>
          d.type() === "prompt"
            ? d.accept("Reviewed isolated bulk removal")
            : d.accept(),
        );
        await page.goto(base + "/games", { waitUntil: "domcontentloaded" });
        const launcher = page.getByRole("button", {
          name: "Global Chat",
          exact: true,
        });
        if (mobile) await launcher.tap();
        else await launcher.click();
        await page.getByText(/^Chatting as /).waitFor();
      }
      const [a, b, c] = pages;
      const api = async (page, data) => {
        const response = await page.request.post(base + "/api/player-chat", {
          headers: { origin: base },
          data,
        });
        return { status: response.status(), body: await response.json() };
      };
      const name =
        (mobile ? "Mobile" : "Desktop") +
        " Private " +
        Date.now().toString().slice(-5);
      await a.getByLabel("New room name").fill(name);
      await a.getByLabel("New room visibility").selectOption("private");
      await a.getByRole("button", { name: "Create", exact: true }).click();
      await a.waitForFunction(
        () => document.querySelector('[aria-label="Chat room"]').value !== "",
      );
      const room = await a
        .getByLabel("Chat room", { exact: true })
        .inputValue();
      const outsiderHistory = await c.request.get(
        base + "/api/player-chat?room=" + room,
      );
      assert.notEqual(outsiderHistory.status(), 200);
      assert.equal(
        (
          await api(c, {
            op: "room-send",
            room,
            text: "Unauthorized",
            nonce: randomUUID(),
          })
        ).status,
        400,
      );
      const outsiderRooms = await (
        await c.request.get(base + "/api/player-chat?rooms=1")
      ).json();
      assert(!outsiderRooms.rooms.some((r) => r.id === room));
      await a.getByText("Room information & controls", { exact: true }).click();
      await a
        .getByRole("heading", { name: "Room settings", exact: true })
        .waitFor();
      await a
        .getByLabel("Room action reason")
        .fill("Verified scoped moderation");
      await a
        .getByLabel("Description", { exact: true })
        .fill("Authorized private room browser verification.");
      await a
        .getByRole("button", { name: "Save room settings", exact: true })
        .click();
      await a.getByText("Room updated.", { exact: true }).waitFor();
      await a
        .getByRole("button", { name: "Create invitation", exact: true })
        .click();
      const link = await a
        .getByLabel("Invitation link — share only with intended members")
        .inputValue();
      assert(new URL(link).hash.startsWith("#roomInvite="));
      assert(!new URL(link).search);
      await b.goto(link, { waitUntil: "domcontentloaded" });
      await b.getByText(/^Chatting as /).waitFor();
      await b.waitForFunction(() => !location.hash.includes("roomInvite"));
      await b.getByText("Join with an invitation", { exact: true }).click();
      await b
        .getByRole("button", { name: "Accept invitation", exact: true })
        .click();
      await b.waitForFunction(
        (r) => document.querySelector('[aria-label="Chat room"]').value === r,
        room,
      );
      await a
        .getByLabel("Global chat message")
        .fill("Private browser exchange " + name);
      await a.getByRole("button", { name: "Send", exact: true }).click();
      await b
        .getByText("Private browser exchange " + name, { exact: true })
        .waitFor();
      const members = await (
        await a.request.get(base + "/api/player-chat?info=" + room)
      ).json();
      const bName = (await b.getByText(/^Chatting as /).textContent()).replace(
        "Chatting as ",
        "",
      );
      const member = members.info.members.find((m) => m.name === bName);
      assert(member);
      await a
        .getByLabel("Room action reason")
        .fill("Verified scoped moderation");
      await a
        .getByRole("combobox", { name: /^Member/ })
        .selectOption(member.id);
      await a.getByRole("combobox", { name: /^Action/ }).selectOption("mute");
      await a
        .getByRole("button", { name: "Apply room action", exact: true })
        .click();
      await b.getByText(/Verified scoped moderation/).waitFor();
      assert(
        await b.getByRole("button", { name: "Send", exact: true }).isDisabled(),
      );
      assert.equal(
        (
          await api(b, {
            op: "room-send",
            room,
            text: "Cannot bypass mute",
            nonce: randomUUID(),
          })
        ).status,
        400,
      );
      await a
        .getByRole("button", { name: "Revoke room restriction", exact: true })
        .click();
      await b
        .getByLabel("Global chat message")
        .fill("After scoped revocation " + name);
      await b.getByRole("button", { name: "Send", exact: true }).click();
      await a
        .getByText("After scoped revocation " + name, { exact: true })
        .waitFor();
      // Exercise real selection controls and two-session removal, not just HTTP status.
      assert.equal(
        await b
          .getByRole("button", { name: "Select messages", exact: true })
          .count(),
        0,
      );
      const history = await (
        await a.request.get(base + "/api/player-chat?room=" + room)
      ).json();
      assert.equal(
        (
          await api(b, {
            op: "room-manage",
            room,
            action: "delete-messages",
            settings: {
              messages: history.messages.map((m) => m.id),
              reason: "Unauthorized member test",
            },
          })
        ).status,
        400,
      );
      await a
        .getByRole("button", { name: "Select messages", exact: true })
        .click();
      for (const message of history.messages)
        await a
          .getByLabel("Select room message " + message.id, { exact: true })
          .check();
      await a
        .getByRole("button", { name: "Remove selected messages", exact: true })
        .click();
      for (const page of [a, b]) {
        await page
          .getByText("Private browser exchange " + name, { exact: true })
          .waitFor({ state: "detached" });
        await page
          .getByText("After scoped revocation " + name, { exact: true })
          .waitFor({ state: "detached" });
      }
      const recoveryText = "Reconnect deletion recovery " + name;
      assert.equal(
        (
          await api(a, {
            op: "room-send",
            room,
            text: recoveryText,
            nonce: randomUUID(),
          })
        ).status,
        200,
      );
      await b.getByText(recoveryText, { exact: true }).waitFor();
      const recoveryHistory = await (
        await a.request.get(base + "/api/player-chat?room=" + room)
      ).json();
      const recoveryId = recoveryHistory.messages.find(
        (m) => m.text === recoveryText,
      ).id;
      blockedCookie = (await contexts[1].cookies()).find(
        (cookie) => cookie.name === "player-chat-id",
      ).value;
      for (const [response, entry] of streams)
        if (entry.cookie.includes(blockedCookie)) {
          entry.forward.destroy();
          response.destroy();
        }
      await b.getByText(/^Reconnecting… ·/).waitFor();
      assert.equal(
        (
          await api(a, {
            op: "room-manage",
            room,
            action: "delete-messages",
            settings: {
              messages: [recoveryId],
              reason: "Test missed event recovery",
            },
          })
        ).status,
        200,
      );
      assert.equal(await b.getByText(recoveryText, { exact: true }).count(), 1);
      blockedCookie = "";
      await b
        .getByText(/^Connected ·/)
        .waitFor({ timeout: 30000 });
      await b
        .getByText(recoveryText, { exact: true })
        .waitFor({ state: "detached", timeout: 30000 });
      console.log(
        mobile ? "mobile" : "desktop",
        "bulk selection/removal, member denial and missed-deletion reconnect recovery passed",
      );
      await a
        .getByRole("combobox", { name: /^Member/ })
        .selectOption(member.id);
      await a
        .getByRole("combobox", { name: /^Action/ })
        .selectOption("moderator");
      await a
        .getByRole("button", { name: "Apply room action", exact: true })
        .click();
      await b.getByText("Room information & controls", { exact: true }).click();
      await b
        .getByRole("heading", { name: "Member moderation", exact: true })
        .waitFor();
      const ban = await api(a, {
        op: "room-manage",
        room,
        action: "ban",
        settings: {
          target: member.id,
          minutes: 15,
          reason: "Verify revoked room access",
        },
      });
      assert.equal(ban.status, 200);
      await b.waitForFunction(
        () => document.querySelector('[aria-label="Chat room"]').value === "",
      );
      assert.notEqual(
        (await b.request.get(base + "/api/player-chat?room=" + room)).status(),
        200,
      );
      const archived = await api(a, {
        op: "room-manage",
        room,
        action: "archive",
        settings: { reason: "Isolated test cleanup" },
      });
      assert.equal(archived.status, 200);
      assert.equal(
        (
          await api(a, {
            op: "room-send",
            room,
            text: "Archived deny",
            nonce: randomUUID(),
          })
        ).status,
        400,
      );
      const deleted = await api(a, {
        op: "room-manage",
        room,
        action: "delete",
        settings: { reason: "Isolated test cleanup" },
      });
      assert.equal(deleted.status, 200);
      if (mobile) {
        for (const viewport of [
          { width: 390, height: 430 },
          { width: 844, height: 390 },
        ]) {
          await a.setViewportSize(viewport);
          await a.getByLabel("Global chat message").focus();
          await a.waitForTimeout(250);
          const box = await a.getByLabel("Global chat message").boundingBox();
          assert(
            box && box.y >= 0 && box.y + box.height <= viewport.height + 2,
            "composer clipped after mobile viewport resize",
          );
          const send = await a
            .getByRole("button", { name: "Send", exact: true })
            .boundingBox();
          assert(
            send && send.y + send.height <= viewport.height + 2,
            "send control clipped after mobile viewport resize",
          );
        }
        console.log(
          "mobile keyboard-sized and landscape composer bounds passed",
        );
      }
      for (const p of pages)
        assert.equal(
          await p.locator("body").evaluate((el) => el.scrollWidth > innerWidth),
          false,
          "horizontal overflow",
        );
      console.log(
        mobile ? "mobile" : "desktop",
        "private discovery/history/send denial; fragment invitation; two-user exchange; scoped mute/revoke; moderator assignment; ban revocation; archive/delete passed",
      );
    } finally {
      blockedCookie = "";
      for (const context of contexts) await context.close();
    }
  }
} finally {
  await browser.close();
  proxy.closeAllConnections();
  await new Promise((resolve) => proxy.close(resolve));
}
