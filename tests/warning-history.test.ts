// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import {
  db,
  session,
  moderate,
  registerAccount,
} from "@/lib/player-chat/server";
import { issueSession } from "@/lib/player-chat/auth";
import {
  administrativeWarningHistory,
  ownWarningHistory,
} from "@/lib/player-chat/warning-history";
import { issueRestriction } from "@/lib/player-chat/policy";
import { warningHistorySchema } from "@/lib/player-chat/warning-schema";
import { changeModeratorPermission } from "@/lib/player-chat/moderator-permissions";
import { GET, POST } from "@/app/api/player-chat/route";
const origin = "https://example.test",
  key = "e".repeat(64);
const root = () =>
  new Request(origin, { headers: { "X-Player-Moderator-Key": key } });
const own = (id: string) =>
  new Request(origin + "/api/player-chat?my-warnings=1", {
    headers: { cookie: "player-chat-id=" + issueSession(id) },
  });
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
  db();
});
it("preserves issued evidence and clears only the current projection while retaining previous notices", () => {
  const target = session("");
  moderate("warn", target.id, "First retained notice", {
    id: "key-administrator",
    kind: "administrator",
  });
  moderate("warn", target.id, "Second retained notice", {
    id: "reviewer",
    kind: "moderator",
  });
  let result = administrativeWarningHistory(root(), target.id, {});
  expect(result.warnings.map((row) => row.reason)).toEqual([
    "Second retained notice",
    "First retained notice",
  ]);
  expect(result.warnings.map((row) => row.current)).toEqual([1, 0]);
  moderate("clear-warning", target.id, null, {
    id: "key-administrator",
    kind: "administrator",
  });
  result = administrativeWarningHistory(root(), target.id, {});
  expect(result.warnings[0].cleared).toBeTypeOf("number");
  expect(result.warnings[0].clearActor).toBe("key-administrator");
  expect(result.warnings[1].reason).toBe("First retained notice");
  expect(result.warnings.every((row) => row.current === 0)).toBe(true);
  expect(
    db().prepare("SELECT 1 FROM player_warnings WHERE user=?").get(target.id),
  ).toBeUndefined();
  expect(() =>
    db()
      .prepare("UPDATE community_warning_history SET reason=? WHERE id=?")
      .run("Changed evidence", result.warnings[0].id),
  ).toThrow("immutable");
  const audit = db()
    .prepare(
      "SELECT result FROM community_audit WHERE action='warning-issued' AND target=? ORDER BY id DESC LIMIT 1",
    )
    .get(target.id)!;
  expect(String(audit.result)).not.toContain("retained notice");
});
it("imports only known current notices once with original times and unknown actors, preserving existing projections", () => {
  const target = session(""),
    created = 123456;
  db()
    .prepare("INSERT INTO player_warnings(user,text,created) VALUES(?,?,?)")
    .run(target.id, "Existing current notice", created);
  db().exec(warningHistorySchema);
  db().exec(warningHistorySchema);
  const result = administrativeWarningHistory(root(), target.id, {});
  expect(result.warnings).toHaveLength(1);
  expect(result.warnings[0]).toMatchObject({
    reason: "Existing current notice",
    created,
    actor: null,
    issuer: "unknown",
    imported: 1,
    current: 1,
  });
  expect(
    db()
      .prepare("SELECT text,created FROM player_warnings WHERE user=?")
      .get(target.id),
  ).toEqual({ text: "Existing current notice", created });
  db()
    .prepare("UPDATE player_warnings SET text=?,created=? WHERE user=?")
    .run("Notice issued during older-release rollback", created + 1, target.id);
  db().exec(warningHistorySchema);
  db().exec(warningHistorySchema);
  const recovered = administrativeWarningHistory(root(), target.id, {});
  expect(recovered.warnings).toHaveLength(2);
  expect(recovered.warnings[0]).toMatchObject({
    reason: "Notice issued during older-release rollback",
    created: created + 1,
    actor: null,
    imported: 1,
    current: 1,
  });
  expect(recovered.warnings[1].reason).toBe("Existing current notice");
});
it("binds own history to opaque session even during bans and redacts private staff/account identifiers", async () => {
  const target = session(""),
    other = session("");
  moderate("warn", target.id, "Private own notice", {
    id: "private-staff-account",
    kind: "administrator",
  });
  moderate("ban", target.id, 15);
  const response = await GET(own(target.id));
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.warnings).toHaveLength(1);
  expect(result.warnings[0]).not.toHaveProperty("actor");
  expect(result.warnings[0]).not.toHaveProperty("clearActor");
  expect(JSON.stringify(result)).not.toContain("private-staff-account");
  expect(ownWarningHistory(own(other.id), {}).warnings).toEqual([]);
  expect(() =>
    ownWarningHistory(
      new Request(origin, {
        headers: { cookie: "player-chat-id=" + target.id },
      }),
      {},
    ),
  ).toThrow("session");
  const blocked = await GET(
    new Request(origin + "/api/player-chat?rooms=1", {
      headers: own(target.id).headers,
    }),
  );
  expect(blocked.status).toBe(403);
});
it("enforces fresh dashboard/warning permissions and protects peer-staff history independently of the route", () => {
  const target = session(""),
    mod = session("");
  registerAccount(
    mod.id,
    "Reviewer" + randomUUID().slice(0, 8),
    "Isolated fixture password 123",
  );
  moderate("community-role", mod.id, "community_moderator");
  const request = own(mod.id);
  expect(() =>
    administrativeWarningHistory(new Request(origin), target.id, {}),
  ).toThrow("permission");
  expect(administrativeWarningHistory(request, target.id, {}).warnings).toEqual(
    [],
  );
  expect(() => administrativeWarningHistory(request, mod.id, {})).toThrow(
    "full administrator",
  );
  db()
    .prepare(
      "UPDATE community_moderation_meta SET value=1 WHERE key='permission-management-ready'",
    )
    .run();
  changeModeratorPermission(root(), {
    user: mod.id,
    permission: "users.warn",
    allowed: false,
    reason: "Reviewed warning-history access restriction.",
  });
  expect(() => administrativeWarningHistory(request, target.id, {})).toThrow(
    "permission",
  );
});
it("uses disjoint bounded pages and rejects invalid cursors without widening target access", () => {
  const target = session("");
  for (let index = 0; index < 60; index++)
    moderate("warn", target.id, "Notice " + index);
  const first = administrativeWarningHistory(root(), target.id, {}),
    second = administrativeWarningHistory(root(), target.id, {
      before: first.next,
    });
  expect(first.warnings).toHaveLength(50);
  expect(second.warnings).toHaveLength(10);
  expect(second.next).toBeNull();
  expect(
    second.warnings.some((row) =>
      first.warnings.some((other) => other.id === row.id),
    ),
  ).toBe(false);
  for (const before of [0, -1, "1", 1.5])
    expect(() =>
      administrativeWarningHistory(root(), target.id, { before }),
    ).toThrow("cursor");
});
it("records the real HTTP actor and rejects forged administrative history requests", async () => {
  const target = session("");
  const response = await POST(
    new Request(origin + "/api/player-chat", {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "X-Player-Moderator-Key": key,
      },
      body: JSON.stringify({
        op: "admin",
        action: "warn",
        target: target.id,
        value: "Actual server actor notice",
        actor: "forged-actor",
      }),
    }),
  );
  expect(response.status).toBe(200);
  expect(
    administrativeWarningHistory(root(), target.id, {}).warnings[0],
  ).toMatchObject({ actor: "key-administrator", issuer: "administrator" });
  const denied = await POST(
    new Request(origin + "/api/player-chat", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({
        op: "admin",
        action: "warning-history",
        target: target.id,
        viewerRole: "admin",
        viewerPermissions: ["*"],
      }),
    }),
  );
  expect(denied.status).toBe(403);
});

it("denies banned moderator administrative requests while preserving own-history transparency and explicit root authorization", async () => {
  const mod = session("");
  registerAccount(
    mod.id,
    "Reviewer" + randomUUID().slice(0, 8),
    "Isolated fixture password 123",
  );
  moderate("community-role", mod.id, "community_moderator");
  const request = own(mod.id);
  const api = async (rootKey = false) =>
    POST(
      new Request(origin + "/api/player-chat", {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          cookie: request.headers.get("cookie")!,
          ...(rootKey ? { "X-Player-Moderator-Key": key } : {}),
        },
        body: JSON.stringify({ op: "admin" }),
      }),
    );
  expect((await api()).status).toBe(200);
  moderate("ban", mod.id, 15);
  expect((await api()).status).toBe(403);
  expect(() => administrativeWarningHistory(request, mod.id, {})).toThrow(
    "permission",
  );
  expect((await GET(request)).status).toBe(200);
  expect((await api(true)).status).toBe(200);
  moderate("unban", mod.id, null);
  issueRestriction("key-administrator", {
    kind: "ban",
    scope: "platform",
    target: mod.id,
    reason: "Reviewed platform access restriction",
    minutes: 15,
  });
  expect((await api()).status).toBe(403);
  expect((await GET(request)).status).toBe(200);
  expect((await api(true)).status).toBe(200);
});
