import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const origin = process.env.COMMUNITY_TEST_URL || "http://127.0.0.1:3190";
assert(
  ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname),
  "Destructive relationship tests require isolated loopback staging.",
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
    const page = await context.newPage();
    await page.goto(origin + "/settings/moderation", {
      waitUntil: "domcontentloaded",
    });
    async function admin(action, value = {}, target) {
      return context.request.post(origin + "/api/player-chat", {
        headers: { origin, "X-Player-Moderator-Key": key },
        data: { op: "admin", action, value, target },
      });
    }
    const ids = [];
    for (let i = 0; i < 2; i++) {
      const guest = await browser.newContext();
      const response = await guest.request.post(origin + "/api/player-chat", {
        headers: { origin },
        data: { op: "session", version: "1" },
      });
      assert.equal(response.status(), 200);
      // Stable IDs are deliberately available to administrators, not cookies.
      const overview = await (await admin()).json();
      const name = (await response.json()).name;
      ids.push(overview.players.find((p) => p.name === name).id);
      await guest.close();
    }
    await page.getByLabel("Moderator key", { exact: true }).fill(key);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("button", { name: "Relationships", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Document relationship", exact: true })
      .click();
    await page.getByLabel("First account ID", { exact: true }).fill(ids[0]);
    await page.getByLabel("Second account ID", { exact: true }).fill(ids[1]);
    await page
      .getByLabel("Supporting evidence", { exact: true })
      .fill(
        "A voluntarily supplied first-party staging report documenting an explicit link for human review.",
      );
    await page.getByLabel(/I have meaningful, legitimate evidence/).check();
    await page
      .getByRole("button", { name: "Submit for human review", exact: true })
      .click();
    await page
      .getByText("Relationship submitted as pending review.", { exact: true })
      .waitFor();
    await page
      .getByRole("combobox", { name: /^Review status/ })
      .selectOption("suspected");
    await page
      .getByLabel("Review reason", { exact: true })
      .fill(
        "Staging human review: meaningful evidence is still under investigation.",
      );
    await page.getByLabel(/I reviewed the evidence/).check();
    await page
      .getByRole("button", { name: "Save human review", exact: true })
      .click();
    await page
      .getByText("Human review saved. No sanctions were transferred.", {
        exact: true,
      })
      .waitFor();
    await page
      .getByRole("combobox", { name: /^Review status/ })
      .selectOption("confirmed");
    await page
      .getByRole("combobox", { name: /^Confidence/ })
      .selectOption("high");
    await page
      .getByLabel("Review reason", { exact: true })
      .fill(
        "Staging review: explicit documented first-party relationship confirmed by a human.",
      );
    await page.getByLabel(/I reviewed the evidence/).check();
    await page
      .getByRole("button", { name: "Save human review", exact: true })
      .click();
    await page
      .getByText("Human review saved. No sanctions were transferred.", {
        exact: true,
      })
      .waitFor();
    const graph = page.getByRole("group", {
      name: "Account relationship graph",
      exact: true,
    });
    assert((await graph.locator('[data-status="confirmed"]').count()) > 0);
    const old = await graph.getAttribute("viewBox");
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    assert.notEqual(await graph.getAttribute("viewBox"), old);
    await page
      .getByRole("button", { name: "Fit to view", exact: true })
      .click();
    await graph.focus();
    const beforePan = await graph.getAttribute("viewBox");
    await page.keyboard.press("ArrowRight");
    assert.notEqual(await graph.getAttribute("viewBox"), beforePan);
    await page
      .getByRole("combobox", { name: /^Review status/ })
      .selectOption("dismissed");
    await page
      .getByLabel("Review reason", { exact: true })
      .fill(
        "Staging false-positive review: relationship dismissed with documented justification.",
      );
    await page.getByLabel(/I reviewed the evidence/).check();
    await page
      .getByRole("button", { name: "Save human review", exact: true })
      .click();
    await page
      .getByText("Human review saved. No sanctions were transferred.", {
        exact: true,
      })
      .waitFor();
    const liveGraph = (
      await (await admin("relationship-graph", { account: ids[0] })).json()
    ).graph;
    const edge = liveGraph.edges.find(
      (e) => e.first === ids[1] || e.second === ids[1],
    );
    assert.equal(edge.status, "dismissed");
    const detail = (
      await (await admin("relationship-detail", {}, edge.id)).json()
    ).detail;
    assert.equal(detail.history.length, 4);
    const stale = await admin("relationship-review", {
      id: edge.id,
      version: 1,
      status: "confirmed",
      confidence: "high",
      evidence:
        "A documented first-party staging report with relevant reviewed evidence.",
      notes: "",
      reason: "A stale staging review must not overwrite newer records.",
      acknowledge: true,
    });
    assert.equal(stale.status(), 400);
    const outsiders = await browser.newContext();
    assert.equal(
      (
        await outsiders.request.post(origin + "/api/player-chat", {
          headers: { origin },
          data: { op: "admin", action: "relationship-graph", value: {} },
        })
      ).status(),
      403,
    );
    await outsiders.close();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    // Next's empty route-announcer is an alert live region, not an application error.
    assert.deepEqual(
      (await page.getByRole("alert").allTextContents()).filter((text) =>
        text.trim(),
      ),
      [],
    );
    await page.getByRole("button", { name: "Fullscreen", exact: true }).click();
    assert(await page.evaluate(() => Boolean(document.fullscreenElement)));
    await page.getByRole("button", { name: "Fullscreen", exact: true }).click();
    await page.evaluate(() => {
      HTMLElement.prototype.requestFullscreen = undefined;
    });
    await page.getByRole("button", { name: "Fullscreen", exact: true }).click();
    await page
      .getByRole("alert")
      .filter({ hasText: "Fullscreen is unavailable in this browser." })
      .waitFor();
    console.log(
      mobile ? "mobile" : "desktop",
      "relationship create/pending, human suspect/confirm/dismiss, timeline persistence, graph rendering/zoom/keyboard pan/fullscreen/fallback, stale review rejection, outsider denial, no horizontal overflow PASSED",
    );
    await context.close();
  }
} finally {
  await browser.close();
}
