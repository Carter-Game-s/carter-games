// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { db, session } from "@/lib/player-chat/server";
import { issueSession } from "@/lib/player-chat/auth";
import { POST } from "@/app/api/player-chat/route";
import {
  relationshipGraph,
  relationshipDetail,
  relationshipSearch,
  createRelationship,
  reviewRelationship,
} from "@/lib/player-chat/relationships";
import {
  relationshipLayout,
  relationshipPath,
} from "@/components/player/relationship-layout";
const key = "b".repeat(64);
const req = (admin = true) =>
  new Request("https://example.test/api/player-chat", {
    headers: { "x-player-moderator-key": admin ? key : "" },
  });
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
});
function pair() {
  return [session(""), session("")];
}
function create() {
  const [a, b] = pair();
  return createRelationship(req(), {
    first: a.id,
    second: b.id,
    classification: "voluntary-evidence",
    evidence:
      "A documented first-party report supplied voluntarily for review.",
    notes: "No automatic sanctions",
    acknowledge: true,
  });
}
function review(detail: ReturnType<typeof create>, status = "suspected") {
  return {
    id: detail.relationship.id,
    version: detail.relationship.version,
    status,
    confidence: status === "confirmed" ? "high" : "low",
    evidence:
      "Reviewed relevant first-party evidence and documented report references.",
    reason: "Authorized human review of relevant evidence.",
    notes: "Reviewed independently; no sanctions transferred.",
    acknowledge: true,
  };
}
it("requires full authorization for every read, search, create and review", () => {
  const detail = create();
  for (const work of [
    () => relationshipGraph(req(false), {}),
    () => relationshipSearch(req(false), { query: "Anonymous" }),
    () => relationshipDetail(req(false), detail.relationship.id),
    () => createRelationship(req(false), {}),
    () => reviewRelationship(req(false), review(detail)),
  ])
    expect(work).toThrow("administrator");
});
it("never infers relationships from shared networks or sessions; new records start pending", () => {
  const before = Number(
    db().prepare("SELECT count(*) AS n FROM community_relationships").get()!.n,
  );
  pair();
  pair();
  expect(
    Number(
      db().prepare("SELECT count(*) AS n FROM community_relationships").get()!
        .n,
    ),
  ).toBe(before);
  const detail = create();
  expect(detail.relationship.status).toBe("pending");
  expect(detail.relationship.reviewer).toBeNull();
  expect(detail.history).toHaveLength(1);
});
it("requires meaningful evidence, distinct existing accounts and explicit acknowledgment", () => {
  const [a, b] = pair();
  const data = {
    first: a.id,
    second: b.id,
    classification: "account-continuity",
    evidence: "Reviewed documented evidence from a first-party report.",
    acknowledge: true,
  };
  expect(() => createRelationship(req(), { ...data, evidence: "IP" })).toThrow(
    "Evidence",
  );
  expect(() => createRelationship(req(), { ...data, second: a.id })).toThrow(
    "different",
  );
  expect(() =>
    createRelationship(req(), { ...data, second: randomUUID() }),
  ).toThrow("existing");
  expect(() =>
    createRelationship(req(), { ...data, classification: "ip-address" }),
  ).toThrow("first-party");
  expect(() =>
    createRelationship(req(), { ...data, acknowledge: false }),
  ).toThrow("Acknowledge");
  const d = createRelationship(req(), data);
  expect(() =>
    createRelationship(req(), { ...data, first: b.id, second: a.id }),
  ).toThrow("already");
  expect(d.relationship.first < d.relationship.second).toBe(true);
});
it("requires high-confidence human confirmation and rejects stale concurrent edits", () => {
  const d = create();
  expect(() =>
    reviewRelationship(req(), { ...review(d, "confirmed"), confidence: "low" }),
  ).toThrow("high-confidence");
  expect(() =>
    reviewRelationship(req(), { ...review(d), acknowledge: false }),
  ).toThrow("human review");
  const confirmed = reviewRelationship(req(), review(d, "confirmed"));
  expect(confirmed.relationship.status).toBe("confirmed");
  expect(() => reviewRelationship(req(), review(d, "dismissed"))).toThrow(
    "changed",
  );
  const dismissed = reviewRelationship(req(), review(confirmed, "dismissed"));
  expect(dismissed.relationship.status).toBe("dismissed");
  expect(dismissed.history.map((h) => h.status)).toEqual([
    "dismissed",
    "confirmed",
    "pending",
  ]);
  expect(
    db()
      .prepare(
        "SELECT count(*) AS n FROM community_audit WHERE action='relationship-review' AND target=?",
      )
      .get(d.relationship.id)!.n,
  ).toBe(2);
});
it("does not transfer sanctions, warning flags, memberships or authentication", () => {
  const d = create();
  db()
    .prepare("UPDATE players SET mute=? WHERE id=?")
    .run(Date.now() + 60000, d.relationship.first);
  const before = db()
    .prepare("SELECT * FROM players WHERE id=?")
    .get(d.relationship.second);
  reviewRelationship(req(), review(d, "confirmed"));
  expect(
    db().prepare("SELECT * FROM players WHERE id=?").get(d.relationship.second),
  ).toEqual(before);
  expect(
    db()
      .prepare("SELECT 1 FROM community_restrictions WHERE target=?")
      .get(d.relationship.second),
  ).toBeUndefined();
});
it("paginates graph data, audits sensitive reads, searches bounded IDs/names and preserves unknown legacy dates", () => {
  const center = session("");
  for (let i = 0; i < 46; i++) {
    const other = session("");
    createRelationship(req(), {
      first: center.id,
      second: other.id,
      classification: "explicit-link",
      evidence:
        "Explicit first-party account link submitted voluntarily for review.",
      acknowledge: true,
    });
  }
  const first = relationshipGraph(req(), { account: center.id });
  expect(first.edges).toHaveLength(40);
  expect(first.nodes.length).toBeLessThanOrEqual(41);
  expect(first.next).not.toBeNull();
  const second = relationshipGraph(req(), {
    account: center.id,
    before: first.next,
  });
  expect(second.edges).toHaveLength(6);
  expect(second.next).toBeNull();
  expect(second.edges.some((e) => first.edges.some((f) => e.id === f.id))).toBe(
    false,
  );
  expect(relationshipSearch(req(), { query: center.id })[0].id).toBe(center.id);
  expect(
    relationshipSearch(req(), { query: "Anonymous" }).length,
  ).toBeLessThanOrEqual(20);
  db().prepare("DELETE FROM community_identity WHERE user=?").run(center.id);
  expect(
    relationshipGraph(req(), { account: center.id }).nodes.find(
      (n) => n.id === center.id,
    )!.created,
  ).toBeNull();
  expect(
    db()
      .prepare(
        "SELECT 1 FROM community_audit WHERE action='relationships-view'",
      )
      .get(),
  ).toBeDefined();
  expect(() => relationshipGraph(req(), { before: -1 })).toThrow("cursor");
});
it("lays out bounded multi-relationship clusters without cycles or duplicate positions", () => {
  const graph = relationshipGraph(req(), {});
  const { positions } = relationshipLayout(graph.nodes, graph.edges);
  expect(positions.size).toBe(graph.nodes.length);
  expect(
    new Set([...positions.values()].map((p) => `${p.x},${p.y}`)).size,
  ).toBe(graph.nodes.length);
});
it("denies actual API access for guests and limited community moderators", async () => {
  const user = session("");
  db()
    .prepare(
      "INSERT INTO player_accounts(user,username,salt,password_hash,role) VALUES(?,?,'test','test','community_moderator')",
    )
    .run(user.id, user.name);
  for (const cookie of ["", issueSession(user.id)])
    for (const action of [
      "relationship-graph",
      "relationship-search",
      "relationship-create",
      "relationship-review",
      "relationship-detail",
    ]) {
      const response = await POST(
        new Request("https://example.test/api/player-chat", {
          method: "POST",
          headers: {
            origin: "https://example.test",
            "content-type": "application/json",
            cookie: cookie ? `player-chat-id=${cookie}` : "",
          },
          body: JSON.stringify({ op: "admin", action, value: {} }),
        }),
      );
      expect(response.status).toBe(403);
    }
});
it("expires old evidence while retaining minimal review history and independently imposed sanctions", () => {
  const detail = create();
  const stale = Date.now() - 366 * 86_400_000;
  db()
    .prepare(
      "UPDATE community_relationships SET updated=?,evidence='Old private evidence',notes='Old internal notes' WHERE id=?",
    )
    .run(stale, detail.relationship.id);
  db()
    .prepare(
      "UPDATE community_relationship_reviews SET created=? WHERE relationship=?",
    )
    .run(stale, detail.relationship.id);
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2 * 86_400_000);
  const retained = relationshipDetail(req(), detail.relationship.id);
  expect(retained.relationship.evidence).toBe("");
  expect(retained.relationship.notes).toBe("");
  expect(retained.relationship.status).toBe("pending");
  expect(retained.history).toHaveLength(1);
  expect(retained.history[0].evidence).toBe("");
  expect(retained.history[0].reason).toContain("retention");
});

it("fits a small connected pair without an empty desktop-width canvas", () => {
  const detail = create();
  const graph = relationshipGraph(req(), {
    account: detail.relationship.first,
  });
  const layout = relationshipLayout(graph.nodes, graph.edges);
  expect(layout.width).toBeLessThan(400);
  expect(layout.positions.size).toBe(2);
});

it("gives vertical and horizontal relationship connectors a curved interaction area", () => {
  for (const end of [
    { x: 40, y: 165 },
    { x: 285, y: 40 },
  ])
    expect(relationshipPath({ x: 40, y: 40 }, end)).toContain(" C");
});
