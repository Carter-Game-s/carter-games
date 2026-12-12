// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { db } from "@/lib/player-chat/server";
import { createCase, caseDetail, caseHistory } from "@/lib/player-chat/cases";
import { POST } from "@/app/api/player-chat/route";
const key = "a".repeat(64),
  origin = "https://example.test";
const request = (authorized = true) =>
  new Request(origin, {
    headers: { "X-Player-Moderator-Key": authorized ? key : "" },
  });
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
});
function fixture(count = 120) {
  const detail = createCase(request(), {
    title: "History review case",
    description: "Documented investigation history for isolated verification.",
  });
  const note = db().prepare(
      "INSERT INTO community_case_notes(case_id,actor,text,created) VALUES(?,?,?,?)",
    ),
    event = db().prepare(
      "INSERT INTO community_case_timeline(case_id,actor,action,reason,result,created) VALUES(?,?,?,?,?,?)",
    );
  for (let i = 0; i < count; i++) {
    note.run(
      detail.record.id,
      "fixture-reviewer",
      "Historical note " + i,
      Date.now(),
    );
    event.run(
      detail.record.id,
      "fixture-reviewer",
      "fixture-review",
      "Historical review " + i,
      "{}",
      Date.now(),
    );
  }
  return detail.record.id;
}
it("returns bounded complete disjoint notes and timeline pages with accurate next cursors", () => {
  const id = fixture(),
    other = fixture(2),
    detail = caseDetail(request(), id);
  expect(detail.notes).toHaveLength(50);
  expect(detail.nextNotes).not.toBeNull();
  expect(detail.timeline).toHaveLength(50);
  expect(detail.nextTimeline).not.toBeNull();
  for (const kind of ["notes", "timeline"] as const) {
    const ids: number[] = [];
    let before: number | undefined;
    for (let page = 0; page < 4; page++) {
      const result = caseHistory(request(), { id, kind, before });
      expect(result.items.length).toBeLessThanOrEqual(50);
      ids.push(...result.items.map((item) => item.id));
      if (result.next === null) break;
      before = result.next;
    }
    expect(ids).toHaveLength(kind === "notes" ? 120 : 121);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    const otherIds = caseHistory(request(), { id: other, kind }).items.map(
      (item) => item.id,
    );
    expect(ids.some((item) => otherIds.includes(item))).toBe(false);
  }
});
it("is stable when another investigator appends between pages and does not change case metadata", () => {
  const id = fixture(60),
    beforeDetail = caseDetail(request(), id),
    first = caseHistory(request(), { id, kind: "notes" });
  db()
    .prepare(
      "INSERT INTO community_case_notes(case_id,actor,text,created) VALUES(?,?,?,?)",
    )
    .run(
      id,
      "another-reviewer",
      "Concurrent independently appended note",
      Date.now(),
    );
  const second = caseHistory(request(), {
    id,
    kind: "notes",
    before: first.next,
  });
  expect(second.items).toHaveLength(10);
  expect(
    second.items.some((item) => first.items.some((row) => row.id === item.id)),
  ).toBe(false);
  expect(caseHistory(request(), { id, kind: "notes" }).items[0]).toHaveProperty(
    "text",
    "Concurrent independently appended note",
  );
  expect(caseDetail(request(), id).record).toEqual(beforeDetail.record);
  const audit = db()
    .prepare(
      "SELECT result FROM community_audit WHERE action='case-history-view' AND target=? ORDER BY id DESC LIMIT 1",
    )
    .get(id)!;
  expect(String(audit.result)).not.toContain("Concurrent independently");
});
it("does not advertise nonexistent older entries and validates kinds/cursors", () => {
  const id = fixture(50),
    detail = caseDetail(request(), id);
  expect(detail.nextNotes).toBeNull();
  expect(detail.nextTimeline).not.toBeNull();
  for (const value of [
    { id, kind: "invented" },
    { id, kind: "notes", before: 0 },
    { id, kind: "timeline", before: "1" },
    { id, kind: "notes", before: 1.5 },
  ])
    expect(() => caseHistory(request(), value)).toThrow();
});
it("requires independent full-administrator authorization and denies forged API requests", async () => {
  const id = fixture(1);
  expect(() => caseHistory(request(false), { id, kind: "notes" })).toThrow(
    "administrator",
  );
  const response = await POST(
    new Request(origin + "/api/player-chat", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({
        op: "admin",
        action: "case-history",
        value: { id, kind: "notes" },
        viewerRole: "admin",
        viewerPermissions: ["*"],
      }),
    }),
  );
  expect(response.status).toBe(403);
});
