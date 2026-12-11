import {
  createRelationship,
  relationshipGraph,
  relationshipDetail,
} from "@/lib/player-chat/relationships";
// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { db, session } from "@/lib/player-chat/server";
import { issueSession } from "@/lib/player-chat/auth";
import { POST } from "@/app/api/player-chat/route";
import {
  caseDetail,
  createCase,
  updateCase,
  noteCase,
  linkCase,
  listCases,
} from "@/lib/player-chat/cases";
const key = "d".repeat(64),
  origin = "https://example.test";
const req = (admin = true) =>
  new Request(origin + "/api/player-chat", {
    headers: { "X-Player-Moderator-Key": admin ? key : "" },
  });
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
});
function create() {
  return createCase(req(), {
    title: "Reviewed incident",
    description:
      "A documented incident requiring authorized human investigation.",
    priority: "normal",
  });
}
function changes(detail: ReturnType<typeof create>) {
  return {
    ...detail.record,
    reason: "Human review of the investigation and relevant evidence.",
    status: "investigating",
  };
}
it("restricts all case reads/writes to full administrators", () => {
  const detail = create();
  for (const work of [
    () => listCases(req(false), {}),
    () => caseDetail(req(false), detail.record.id),
    () => createCase(req(false), {}),
    () => updateCase(req(false), {}),
    () => noteCase(req(false), {}),
    () => linkCase(req(false), {}),
  ])
    expect(work).toThrow("administrator");
});
it("creates real cases with server timestamps and independently versioned metadata", () => {
  const detail = create();
  expect(detail.record.status).toBe("open");
  expect(detail.record.version).toBe(1);
  expect(detail.record.created).toBeGreaterThan(0);
  expect(detail.timeline[0].action).toBe("case-create");
  const updated = updateCase(req(), changes(detail));
  expect(updated.record.version).toBe(2);
  expect(updated.record.status).toBe("investigating");
  expect(() => updateCase(req(), changes(detail))).toThrow("changed");
});
it("preserves concurrent notes independently of metadata versions and audits every append", () => {
  const detail = create();
  noteCase(req(), {
    id: detail.record.id,
    text: "First investigator's independent note.",
  });
  noteCase(req(), {
    id: detail.record.id,
    text: "Second investigator's independent note.",
  });
  const updated = updateCase(req(), changes(detail));
  expect(updated.notes).toHaveLength(2);
  expect(updated.record.version).toBe(2);
  expect(updated.timeline.filter((e) => e.action === "case-note")).toHaveLength(
    2,
  );
});
it("validates assignment, status, reason and resolutions without changing sanctions", () => {
  const detail = create(),
    user = session("");
  expect(() =>
    updateCase(req(), { ...changes(detail), assignee: user.id }),
  ).toThrow("moderator");
  expect(() =>
    updateCase(req(), {
      ...changes(detail),
      status: "resolved",
      resolution: "",
    }),
  ).toThrow("Resolution");
  const done = updateCase(req(), {
    ...changes(detail),
    status: "resolved",
    resolution: "Human review completed with documented outcome.",
    assignee: "key-administrator",
  });
  expect(done.record.status).toBe("resolved");
  expect(
    db().prepare("SELECT count(*) AS n FROM community_restrictions").get()!.n,
  ).toBe(0);
});
it("validates and freezes bounded relevant evidence, excluding account credentials", () => {
  const user = session("");
  db()
    .prepare(
      "INSERT INTO player_accounts(user,username,salt,password_hash) VALUES(?,?,'never-copy','never-copy')",
    )
    .run(user.id, user.name);
  const detail = create();
  const linked = linkCase(req(), {
    id: detail.record.id,
    kind: "account",
    target: user.id,
  });
  expect(linked.entities).toHaveLength(1);
  expect(linked.entities[0].snapshot).not.toMatch(
    /salt|password|token|never-copy/,
  );
  const name = user.name;
  db()
    .prepare("UPDATE players SET name=? WHERE id=?")
    .run("Changed" + randomUUID().slice(0, 8), user.id);
  expect(
    JSON.parse(caseDetail(req(), detail.record.id).entities[0].snapshot).name,
  ).toBe(name);
  expect(
    linkCase(req(), { id: detail.record.id, kind: "account", target: user.id })
      .entities,
  ).toHaveLength(1);
  expect(() =>
    linkCase(req(), { id: detail.record.id, kind: "session", target: user.id }),
  ).toThrow("supported");
  expect(() =>
    linkCase(req(), {
      id: detail.record.id,
      kind: "account",
      target: randomUUID(),
    }),
  ).toThrow("not found");
});
it("rolls back case creation and audit records if any linked evidence is invalid", () => {
  const count = Number(
    db().prepare("SELECT count(*) AS n FROM community_cases").get()!.n,
  );
  expect(() =>
    createCase(req(), {
      title: "Must roll back",
      description:
        "Invalid related evidence must roll back this entire transaction.",
      entities: [{ kind: "account", target: randomUUID() }],
    }),
  ).toThrow("not found");
  expect(
    Number(db().prepare("SELECT count(*) AS n FROM community_cases").get()!.n),
  ).toBe(count);
});
it("paginates cases and filters real status/title without all-record exports", () => {
  for (let i = 0; i < 24; i++)
    createCase(req(), {
      title: "Pagination incident " + i,
      description: "A bounded staged case record for pagination verification.",
    });
  const first = listCases(req(), { query: "Pagination" });
  expect(first.cases).toHaveLength(20);
  const second = listCases(req(), { query: "Pagination", before: first.next });
  expect(second.cases).toHaveLength(4);
  expect(second.next).toBeNull();
  expect(second.cases.some((c) => first.cases.some((f) => f.id === c.id))).toBe(
    false,
  );
  expect(
    listCases(req(), { status: "resolved" }).cases.every(
      (c) => c.status === "resolved",
    ),
  ).toBe(true);
});
it("enforces authorization through actual API requests for guests and limited moderators", async () => {
  const user = session("");
  db()
    .prepare(
      "INSERT INTO player_accounts(user,username,salt,password_hash,role) VALUES(?,?,'test','test','community_moderator')",
    )
    .run(user.id, user.name);
  for (const token of ["", issueSession(user.id)])
    for (const action of [
      "case-list",
      "case-detail",
      "case-create",
      "case-update",
      "case-note",
      "case-link",
    ]) {
      const response = await POST(
        new Request(origin + "/api/player-chat", {
          method: "POST",
          headers: {
            origin,
            "content-type": "application/json",
            cookie: token ? `player-chat-id=${token}` : "",
          },
          body: JSON.stringify({ op: "admin", action, value: {} }),
        }),
      );
      expect(response.status).toBe(403);
    }
});

it("associates reviewed relationships and participants with cases without transferring sanctions or confirming suspicions", () => {
  const first = session(""),
    second = session("");
  const relationship = createRelationship(req(), {
    first: first.id,
    second: second.id,
    classification: "voluntary-evidence",
    evidence:
      "A documented first-party report supplied voluntarily for review.",
    acknowledge: true,
  }).relationship;
  const detail = create();
  const linked = linkCase(req(), {
    id: detail.record.id,
    kind: "relationship",
    target: relationship.id,
  });
  expect(linked.entities.filter((e) => e.kind === "account")).toHaveLength(2);
  expect(linked.entities.filter((e) => e.kind === "relationship")).toHaveLength(
    1,
  );
  const graph = relationshipGraph(req(), { caseId: detail.record.id });
  expect(graph.edges.map((e) => e.id)).toEqual([relationship.id]);
  expect(graph.counts.pending).toBe(1);
  expect(graph.nodes.every((n) => n.cases === 1)).toBe(true);
  expect(relationshipDetail(req(), relationship.id).cases?.[0].id).toBe(
    detail.record.id,
  );
  expect(graph.edges[0].status).toBe("pending");
  expect(
    db().prepare("SELECT count(*) AS n FROM community_restrictions").get()!.n,
  ).toBe(0);
  const other = create();
  expect(
    relationshipGraph(req(), { caseId: other.record.id }).edges,
  ).toHaveLength(0);
});

it("rolls back a relationship association atomically if its participant links exceed the case limit", () => {
  const first = session(""),
    second = session("");
  const relationship = createRelationship(req(), {
    first: first.id,
    second: second.id,
    classification: "voluntary-evidence",
    evidence:
      "A documented first-party report supplied voluntarily for review.",
    acknowledge: true,
  }).relationship;
  const detail = create();
  const insert = db().prepare(
    "INSERT INTO community_case_entities(case_id,kind,target,snapshot,actor,created) VALUES(?,'account',?,'{}','test',?)",
  );
  for (let i = 0; i < 99; i++)
    insert.run(detail.record.id, randomUUID(), Date.now());
  expect(() =>
    linkCase(req(), {
      id: detail.record.id,
      kind: "relationship",
      target: relationship.id,
    }),
  ).toThrow("100");
  expect(caseDetail(req(), detail.record.id).entities).toHaveLength(99);
  expect(
    relationshipGraph(req(), { caseId: detail.record.id }).edges,
  ).toHaveLength(0);
});
it("dispatches successful full-administrator case operations through the real HTTP handler", async () => {
  const call = (action: string, value: unknown) =>
    POST(
      new Request(origin + "/api/player-chat", {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "X-Player-Moderator-Key": key,
        },
        body: JSON.stringify({ op: "admin", action, value }),
      }),
    );
  const created = await call("case-create", {
    title: "HTTP investigation",
    description:
      "A real handler integration test for protected case operations.",
  });
  expect(created.status).toBe(200);
  const id = (await created.json()).detail.record.id;
  const note = await call("case-note", {
    id,
    text: "Appended through the authorized HTTP endpoint.",
  });
  expect(note.status).toBe(200);
  expect((await note.json()).detail.notes).toHaveLength(1);
  const listed = await call("case-list", { query: "HTTP investigation" });
  expect((await listed.json()).cases[0].id).toBe(id);
});
