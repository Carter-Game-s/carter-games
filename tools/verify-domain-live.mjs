// Read-only administration and public feature checks; no moderation mutations.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
const origin = "https://play.thecarter.xyz";
const key = (
  await readFile("/etc/carter-player-chat-admin.key", "utf8")
).trim();
assert(
  /^[a-f0-9]{64}$/.test(key),
  "An existing private administrator key is required.",
);
const browser = await chromium.launch({
  executablePath: process.env.PW_BROWSER_PATH,
  args: ["--no-sandbox"],
});
try {
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
  });
  await context.addInitScript(() =>
    localStorage.setItem("getmoremath-player-agreement", "1"),
  );
  const api = async (data, admin = false) =>
    context.request.post(origin + "/api/player-chat", {
      headers: { origin, ...(admin ? { "X-Player-Moderator-Key": key } : {}) },
      data,
    });
  assert.equal((await api({ op: "session", version: "1" })).status(), 200);
  const cookie = (await context.cookies(origin + "/api/player-chat")).find(
    (item) => item.name === "player-chat-id",
  );
  assert(
    cookie &&
      cookie.domain === "play.thecarter.xyz" &&
      cookie.httpOnly &&
      cookie.secure &&
      cookie.sameSite === "Strict",
    "New-domain host-only secure cookie expected.",
  );
  assert.equal((await api({ op: "admin" })).status(), 403);
  assert.equal((await api({ op: "admin" }, true)).status(), 200);
  const page = await context.newPage();
  await page.goto(origin + "/settings/moderation", {
    waitUntil: "domcontentloaded",
  });
  await page.getByLabel("Moderator key", { exact: true }).fill(key);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page
    .getByRole("button", { name: "Relationships", exact: true })
    .click();
  const graph = await api(
    { op: "admin", action: "relationship-graph", value: {} },
    true,
  );
  assert.equal(graph.status(), 200);
  assert(Array.isArray((await graph.json()).graph.nodes));
  await page.getByRole("button", { name: "Cases", exact: true }).click();
  await page
    .getByRole("button", { name: "Open investigation", exact: true })
    .waitFor();
  assert.equal((await context.request.get(origin + "/browser")).status(), 401);
  assert.equal(
    (
      await context.request.get(origin + "/api/browser?status=1", {
        headers: { "X-Carter-Browser-User": "administrator" },
      })
    ).status(),
    401,
  );
  console.log(
    "Live secure host-only session cookie, ordinary-user denial, real administrator sign-in, relationship graph/case reads and approved-browser protection PASSED.",
  );
  const availability = await context.request.get(origin + "/api/chat");
  assert.equal(availability.status(), 200);
  const result = await context.request.post(origin + "/api/chat", {
    headers: { origin },
    data: {
      messages: [{ role: "user", content: "Reply with OK only." }],
      stream: true,
    },
    timeout: 120000,
  });
  assert.equal(result.status(), 200);
  assert((await result.text()).trim().length > 0);
  console.log("Live AI streaming returned generated text.");
  const sound = await context.request.get(origin + "/api/sounds?mode=all");
  assert.equal(sound.status(), 200);
  assert((await sound.json()).sounds.length > 0);
  console.log("Live soundboard returned actual catalog data.");
  await context.close();
} catch (error) {
  // Playwright action errors can include the value passed to fill().
  // Preserve useful diagnostics without exposing the private moderator key.
  const message = error instanceof Error ? error.message : String(error);
  throw new Error(message.replaceAll(key, "[redacted moderator credential]"));
} finally {
  await browser.close();
}
