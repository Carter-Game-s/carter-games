import { chromium } from "playwright";
import { DatabaseSync } from "node:sqlite";
import { readFile, realpath } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const origin = process.env.COMMUNITY_TEST_URL || "http://127.0.0.1:3190";
assert(
  ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname),
  "Destructive case tests require isolated loopback staging.",
);
const fixtureFile = await realpath(
  process.env.COMMUNITY_TEST_DB || "/tmp/carter-community-stage.sqlite",
);
assert(
  fixtureFile.startsWith("/tmp/carter-community-stage"),
  "History fixtures require the isolated staging database.",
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
    const call = (action, value = {}, target) =>
      context.request.post(origin + "/api/player-chat", {
        headers: { origin, "X-Player-Moderator-Key": key },
        data: { op: "admin", action, value, target },
      });
    const fixtureNames = [];
    for (let i = 0; i < 2; i++) {
      const guest = await browser.newContext();
      const response = await guest.request.post(origin + "/api/player-chat", {
        headers: { origin },
        data: { op: "session", version: "1" },
      });
      assert.equal(response.status(), 200);
      fixtureNames.push((await response.json()).name);
      await guest.close();
    }
    const overview = await (await call()).json();
    const fixturePlayers = fixtureNames.map((name) =>
      overview.players.find((p) => p.name === name),
    );
    assert(
      overview.players.length >= 2,
      "Use the isolated room fixtures first.",
    );
    const relation = await call("relationship-create", {
      first: fixturePlayers[0].id,
      second: fixturePlayers[1].id,
      classification: "voluntary-evidence",
      evidence:
        "A voluntarily supplied first-party staging report for this isolated case investigation.",
      acknowledge: true,
    });
    assert.equal(relation.status(), 200);
    const relationship = (await relation.json()).detail.relationship;
    const page = await context.newPage();
    await page.goto(origin + "/settings/moderation", {
      waitUntil: "domcontentloaded",
    });
    await page.getByLabel("Moderator key", { exact: true }).fill(key);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Cases", exact: true }).click();
    await page
      .getByRole("button", { name: "Open investigation", exact: true })
      .click();
    const panel = page.getByRole("complementary", {
      name: "Moderation case details",
    });
    const title = "Incident " + randomUUID().slice(0, 8);
    await panel.getByLabel("Case title", { exact: true }).fill(title);
    await panel
      .getByLabel("Case description", { exact: true })
      .fill(
        "A documented first-party staging incident requiring independent human investigation.",
      );
    await panel
      .getByRole("button", { name: "Create case", exact: true })
      .click();
    await page
      .getByText("Case saved with an audit trail.", { exact: true })
      .waitFor();
    const found = (await (await call("case-list", { query: title })).json())
      .cases[0];
    assert(found);
    const note =
      "A reviewed note <img src=x onerror=window.__caseXss=true> rendered strictly as text.";
    await panel.getByLabel("Internal case note", { exact: true }).fill(note);
    await panel
      .getByRole("button", { name: "Append note", exact: true })
      .click();
    await panel.getByText(note, { exact: true }).waitFor();
    assert(!(await page.evaluate(() => window.__caseXss)));
    const peer = await browser.newContext();
    const peerCall = (action, value) =>
      peer.request.post(origin + "/api/player-chat", {
        headers: { origin, "X-Player-Moderator-Key": key },
        data: { op: "admin", action, value },
      });
    assert.equal(
      (
        await peerCall("case-note", {
          id: found.id,
          text: "Second investigator note retained independently.",
        })
      ).status(),
      200,
    );
    assert.equal(
      (
        await peerCall("case-update", {
          ...found,
          status: "investigating",
          reason:
            "A second investigator updated metadata after independent human review.",
        })
      ).status(),
      200,
    );
    await panel
      .getByLabel("Metadata change reason", { exact: true })
      .fill(
        "This stale edit must not overwrite the second investigator's metadata.",
      );
    await panel
      .getByRole("button", { name: "Save investigation", exact: true })
      .click();
    await page
      .getByRole("alert")
      .filter({ hasText: "Case changed. Reload before editing." })
      .waitFor();
    await panel
      .getByRole("button", { name: "Reload case", exact: true })
      .click();
    await panel
      .getByText("Second investigator note retained independently.", {
        exact: true,
      })
      .waitFor();
    await panel
      .getByRole("combobox", { name: /^Related record type/ })
      .selectOption("relationship");
    await panel
      .getByLabel("Related record ID", { exact: true })
      .fill(relationship.id);
    await panel
      .getByRole("button", { name: "Link evidence", exact: true })
      .click();
    await page
      .getByText("Related evidence preserved and linked.", { exact: true })
      .waitFor();
    await page
      .getByRole("button", {
        name: "View case relationship graph",
        exact: true,
      })
      .click();
    const graph = page.getByRole("group", {
      name: "Account relationship graph",
      exact: true,
    });
    await graph.waitFor();
    await graph.getByRole("button", { name: /^pending relationship/ }).click();
    await page
      .getByRole("heading", { name: "Relationship evidence", exact: true })
      .waitFor();
    const actual = (await (await call("case-detail", {}, found.id)).json())
      .detail;
    assert.equal(actual.notes.length, 2);
    assert.equal(actual.entities.filter((e) => e.kind === "account").length, 2);
    assert.equal(
      actual.entities.filter((e) => e.kind === "relationship").length,
      1,
    );
    const filtered = (
      await (await call("relationship-graph", { caseId: found.id })).json()
    ).graph;
    assert.equal(filtered.edges.length, 1);
    assert.equal(filtered.edges[0].status, "pending");
    // Seed only this newly created isolated case beyond one history page. The
    // actual append endpoint and concurrent-investigator workflow ran above.
    const fixtureDb = new DatabaseSync(fixtureFile);
    try {
      assert.equal(
        fixtureDb
          .prepare("SELECT title FROM community_cases WHERE id=?")
          .get(found.id).title,
        title,
      );
      fixtureDb.exec("BEGIN IMMEDIATE");
      for (let index = 0; index < 55; index++) {
        fixtureDb
          .prepare(
            "INSERT INTO community_case_notes(case_id,actor,text,created) VALUES(?,?,?,?)",
          )
          .run(
            found.id,
            "isolated-history-fixture",
            "Paged note " + index,
            Date.now(),
          );
        fixtureDb
          .prepare(
            "INSERT INTO community_case_timeline(case_id,actor,action,reason,result,created) VALUES(?,?,?,?,?,?)",
          )
          .run(
            found.id,
            "isolated-history-fixture",
            "fixture-history",
            "Paged review " + index,
            "{}",
            Date.now(),
          );
      }
      fixtureDb.exec("COMMIT");
    } finally {
      fixtureDb.close();
    }
    await panel
      .getByRole("button", { name: "Reload case", exact: true })
      .click();
    const notes = panel.getByRole("region", {
      name: "Case notes",
      exact: true,
    });
    const timeline = panel.getByRole("region", {
      name: "Case timeline",
      exact: true,
    });
    await notes.getByText("Paged note 54", { exact: true }).waitFor();
    await page
      .getByRole("button", {
        name: "View case relationship graph",
        exact: true,
      })
      .click();
    await graph.waitFor();
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    const graphView = await graph.getAttribute("viewBox");
    await notes
      .getByRole("button", { name: "Older notes", exact: true })
      .click();
    await notes.getByText(note, { exact: true }).waitFor();
    assert.equal(
      await notes
        .getByRole("button", { name: "Older notes", exact: true })
        .isDisabled(),
      true,
    );
    assert.equal(
      await graph.getAttribute("viewBox"),
      graphView,
      "History paging must preserve graph position.",
    );
    await notes
      .getByRole("button", { name: "Newer notes", exact: true })
      .click();
    await notes.getByText("Paged note 54", { exact: true }).waitFor();
    await notes
      .getByRole("button", { name: "Older notes", exact: true })
      .click();
    await notes.getByText(note, { exact: true }).waitFor();
    await notes
      .getByRole("button", { name: "Latest notes", exact: true })
      .click();
    await notes.getByText("Paged note 54", { exact: true }).waitFor();
    await timeline
      .getByRole("button", { name: "Older timeline", exact: true })
      .click();
    await timeline.getByText("case create", { exact: true }).waitFor();
    assert.equal(await graph.getAttribute("viewBox"), graphView);
    console.log(
      mobile ? "mobile" : "desktop",
      "actual older/newer/latest case-note pages, original timeline access, bounded pages and preserved graph viewport PASSED",
    );
    await panel
      .getByRole("combobox", { name: /^Investigation status/ })
      .selectOption("resolved");
    await panel
      .getByLabel("Resolution summary", { exact: true })
      .fill(
        "Independent human review completed; this staged incident is resolved.",
      );
    await panel
      .getByLabel("Metadata change reason", { exact: true })
      .fill(
        "Resolve only this isolated staged investigation after reviewing all notes.",
      );
    await panel
      .getByRole("button", { name: "Save investigation", exact: true })
      .click();
    await page
      .getByText("Case saved with an audit trail.", { exact: true })
      .waitFor();
    assert.equal(
      (await (await call("case-detail", {}, found.id)).json()).detail.record
        .status,
      "resolved",
    );
    await page
      .getByRole("button", { name: "Relationships", exact: true })
      .click();
    await page
      .getByLabel("Account name or stable ID", { exact: true })
      .fill(fixtureNames[0]);
    await page
      .getByRole("button", { name: "Find accounts", exact: true })
      .click();
    const matches = page.getByRole("list", { name: "Account search results" });
    await matches
      .locator("li")
      .filter({
        has: page.getByRole("button", { name: fixtureNames[0], exact: true }),
      })
      .getByRole("button", { name: "Open cluster", exact: true })
      .click();
    const firstName =
      relationship.first === fixturePlayers[0].id
        ? fixtureNames[0]
        : fixtureNames[1];
    const secondName =
      relationship.first === fixturePlayers[0].id
        ? fixtureNames[1]
        : fixtureNames[0];
    await page
      .getByRole("group", { name: "Account relationship graph", exact: true })
      .getByRole("button", {
        name: `pending relationship ${firstName} and ${secondName}`,
        exact: true,
      })
      .click();
    await page.getByRole("button", { name: title, exact: true }).click();
    await page
      .getByRole("complementary", { name: "Moderation case details" })
      .getByRole("button", { name: "Reload case", exact: true })
      .waitFor();
    assert.equal(
      await page.getByLabel("Case title", { exact: true }).inputValue(),
      title,
    );
    assert.equal(
      await page
        .getByRole("combobox", { name: /^Investigation status/ })
        .inputValue(),
      "resolved",
    );
    const outsider = await browser.newContext();
    assert.equal(
      (
        await outsider.request.post(origin + "/api/player-chat", {
          headers: { origin },
          data: { op: "admin", action: "case-detail", target: found.id },
        })
      ).status(),
      403,
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    assert.deepEqual(
      (await page.getByRole("alert").allTextContents()).filter((t) => t.trim()),
      [],
    );
    console.log(
      mobile ? "mobile" : "desktop",
      "case creation, two-session notes/conflict rejection, evidence snapshots, pending relationship/participant links, actual scoped graph, human resolution, XSS-safe text, unauthorized denial and layout PASSED",
    );
    await outsider.close();
    await peer.close();
    await context.close();
  }
} finally {
  await browser.close();
}
