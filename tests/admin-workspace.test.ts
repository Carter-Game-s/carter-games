// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { db, session } from "@/lib/player-chat/server";
import {
  createRoom,
  createInvite,
  acceptInvite,
  postRoomMessage,
} from "@/lib/player-chat/rooms";
import {
  administrativeRooms,
  administrativeAudit,
  administrativePlayerSearch,
  administrativePlayerRestrictions,
  administrativePlayerNameHistory,
} from "@/lib/player-chat/admin-workspace";
import { POST } from "@/app/api/player-chat/route";
const key = "c".repeat(64),
  origin = "https://example.test";
const req = (admin = true) =>
  new Request(origin + "/api/player-chat", {
    headers: { "X-Player-Moderator-Key": admin ? key : "" },
  });
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "1");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
});
async function request(
  action: string,
  target?: string,
  value?: unknown,
  admin = true,
) {
  return POST(
    new Request(origin + "/api/player-chat", {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "X-Player-Moderator-Key": admin ? key : "",
      },
      body: JSON.stringify({ op: "admin", action, target, value }),
    }),
  );
}
it("rejects unauthorized directory, audit and private inspector/actions on the server", async () => {
  expect(() => administrativeRooms(req(false), {})).toThrow("administrator");
  expect(() => administrativeAudit(req(false), {})).toThrow("administrator");
  for (const action of [
    "admin-rooms",
    "admin-audit",
    "admin-room-inspect",
    "admin-room-action",
    "admin-player-restrictions",
    "admin-player-name-history",
  ])
    expect((await request(action, undefined, {}, false)).status).toBe(403);
});
it("paginates and audits a full administrator's account restriction history", async () => {
  const target = "restriction-history-" + randomUUID();
  db()
    .prepare("INSERT INTO players(id,name,seen,mute,ban) VALUES(?,?,?,?,?)")
    .run(target, "Restriction history", Date.now(), 0, 0);
  const created = Date.now();
  for (let i = 0; i < 32; i++)
    db()
      .prepare(
        `INSERT INTO community_restrictions
          (id,kind,scope,rooms,target,reason,actor,created,expires,seconds)
         VALUES(?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        `history-${String(i).padStart(2, "0")}`,
        i % 2 ? "mute" : "ban",
        i % 3 ? "platform" : "rooms",
        i % 3 ? "[]" : '["room-one"]',
        target,
        "Documented test restriction " + i,
        "test-moderator",
        created - i,
        i % 2 ? created + 60_000 : null,
        0,
      );
  const first = administrativePlayerRestrictions(req(), target, {});
  expect(first.restrictions).toHaveLength(30);
  expect(first.next).not.toBeNull();
  expect(first.restrictions[0]).toMatchObject({
    id: "history-00",
    authority: "platform",
  });
  const second = administrativePlayerRestrictions(req(), target, {
    before: first.next,
  });
  expect(second.restrictions).toHaveLength(2);
  expect(
    second.restrictions.some((row) =>
      first.restrictions.some((prior) => prior.id === row.id),
    ),
  ).toBe(false);
  expect(
    db()
      .prepare(
        "SELECT count(*) AS count FROM community_audit WHERE action='admin-player-restrictions-view' AND target=?",
      )
      .get(target) as { count: number },
  ).toMatchObject({ count: 2 });
  expect(() =>
    administrativePlayerRestrictions(req(false), target, {}),
  ).toThrow("administrator");
  expect(
    (await request("admin-player-restrictions", target, {}, false)).status,
  ).toBe(403);
});
it("returns only retained previous names to full administrators and audits the read", async () => {
  const target = "name-history-review-" + randomUUID();
  const now = Date.now();
  db()
    .prepare("INSERT INTO players(id,name,seen,mute,ban) VALUES(?,?,?,?,?)")
    .run(target, "CurrentName", now, 0, 0);
  db()
    .prepare(
      "INSERT INTO community_name_history(user,name,changed) VALUES(?,?,?)",
    )
    .run(target, "RecentName", now - 10_000);
  db()
    .prepare(
      "INSERT INTO community_name_history(user,name,changed) VALUES(?,?,?)",
    )
    .run(target, "ExpiredName", now - 91 * 86_400_000);
  expect(administrativePlayerNameHistory(req(), target).history).toEqual([
    { name: "RecentName", changed: now - 10_000 },
  ]);
  expect(
    db()
      .prepare(
        "SELECT count(*) AS count FROM community_audit WHERE action='admin-player-name-history-view' AND target=?",
      )
      .get(target) as { count: number },
  ).toMatchObject({ count: 1 });
  expect(() => administrativePlayerNameHistory(req(false), target)).toThrow(
    "administrator",
  );
  expect(
    (await request("admin-player-name-history", target, undefined, false))
      .status,
  ).toBe(403);
});
it("paginates room directory with actual membership/report counts and visibility filters", () => {
  for (let i = 0; i < 34; i++)
    createRoom(session(""), "Directory " + randomUUID().slice(0, 8), {
      visibility: i % 2 ? "private" : "public",
    });
  const first = administrativeRooms(req(), {});
  expect(first.rooms).toHaveLength(30);
  expect(first.next).not.toBeNull();
  const second = administrativeRooms(req(), { before: first.next });
  expect(second.rooms).toHaveLength(4);
  expect(second.rooms.some((r) => first.rooms.some((f) => r.id === f.id))).toBe(
    false,
  );
  expect(
    administrativeRooms(req(), { visibility: "private" }).rooms,
  ).toHaveLength(17);
  expect(first.rooms[0].members).toBe(1);
  expect(first.rooms[0].reports).toBe(0);
  expect(() => administrativeRooms(req(), { before: 0 })).toThrow("cursor");
  expect(() => administrativeRooms(req(), { visibility: "invented" })).toThrow(
    "visibility",
  );
});
it("supports audited private inspection and scoped action without joining or exporting legacy overview", async () => {
  const owner = session(""),
    member = session("");
  const room = createRoom(owner, "Private " + randomUUID().slice(0, 8), {
    visibility: "private",
  });
  acceptInvite(
    member,
    createInvite(owner, room.id, { minutes: 15, uses: 1 }).token,
  );
  const response = await request("admin-room-inspect", room.id);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.info.room.id).toBe(room.id);
  expect(body.players).toBeUndefined();
  expect(body.info.members).toHaveLength(2);
  expect(
    db()
      .prepare(
        "SELECT 1 FROM community_room_members WHERE room=? AND user='key-administrator'",
      )
      .get(room.id),
  ).toBeUndefined();
  const action = await request("admin-room-action", room.id, {
    action: "pause",
    settings: {
      reason: "Human review requires pausing this specific room.",
      minutes: 15,
    },
  });
  expect(action.status).toBe(200);
  expect(() =>
    postRoomMessage(
      member,
      room.id,
      "This direct send should be paused",
      randomUUID(),
    ),
  ).toThrow("paused");
  const result = await action.json();
  const restriction = result.info.restrictions.find(
    (r: { kind: string }) => r.kind === "pause",
  );
  expect(restriction).toBeDefined();
  expect(
    (
      await request("admin-room-action", room.id, {
        action: "revoke",
        settings: {
          restriction: restriction.id,
          reason: "Review complete; restore only this room restriction.",
        },
      })
    ).status,
  ).toBe(200);
  postRoomMessage(
    member,
    room.id,
    "This scoped pause has been revoked",
    randomUUID(),
  );
});
it("provides bounded read-only audit pages with actor/action/target/reason/state and records access", () => {
  const first = administrativeAudit(req(), {});
  expect(first.events.length).toBeLessThanOrEqual(40);
  expect(first.events[0]).toHaveProperty("actor");
  expect(first.events[0]).toHaveProperty("result");
  const marker = "audit-reason-" + randomUUID();
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(
      "moderator-id",
      "documented-review",
      "room-id",
      "Searchable note " + marker,
      Date.now(),
      "{}",
    );
  const filtered = administrativeAudit(req(), {
    query: ("searchable note " + marker).toLowerCase(),
  });
  expect(filtered.events).toHaveLength(1);
  expect(filtered.events[0].reason).toBe("Searchable note " + marker);
  expect(
    db()
      .prepare("SELECT 1 FROM community_audit WHERE action='admin-audit-view'")
      .get(),
  ).toBeDefined();
});

it("searches the full player directory by display name, saved username, ID, and label with stable pages", async () => {
  const marker = randomUUID();
  const playerId = "lookup-user-" + marker;
  db()
    .prepare("INSERT INTO players(id,name,seen,mute,ban) VALUES(?,?,?,?,?)")
    .run(playerId, "Display-" + marker, Date.now(), 0, 0);
  db()
    .prepare(
      "INSERT INTO player_accounts(user,username,salt,password_hash,role,moderator_name) VALUES(?,?,?,?,?,?)",
    )
    .run(
      playerId,
      "saved-login-" + marker,
      "test-salt",
      "test-hash",
      "player",
      null,
    );
  db()
    .prepare("INSERT INTO player_labels(user,label,updated) VALUES(?,?,?)")
    .run(playerId, "Case-Note-" + marker, Date.now());
  db()
    .prepare(
      "INSERT INTO community_name_history(user,name,changed) VALUES(?,?,?)",
    )
    .run(playerId, "Former-Display-" + marker, Date.now() - 10 * 86_400_000);

  for (const query of [
    "DISPLAY-" + marker,
    "saved-login-" + marker,
    "lookup-user-" + marker.slice(0, 8),
    "case-note-" + marker,
    "former-display-" + marker,
  ]) {
    const result = administrativePlayerSearch(req(), { query });
    expect(result.players).toHaveLength(1);
    expect(result.players[0]).toMatchObject({
      id: playerId,
      name: "Display-" + marker,
      username: "saved-login-" + marker,
      label: "Case-Note-" + marker,
      role: "player",
    });
    expect(result.players[0]).not.toHaveProperty("salt");
    expect(result.players[0]).not.toHaveProperty("password_hash");
  }

  const expiredId = "expired-name-user-" + marker;
  db()
    .prepare("INSERT INTO players(id,name,seen,mute,ban) VALUES(?,?,?,?,?)")
    .run(expiredId, "Current-Expired-" + marker, Date.now(), 0, 0);
  db()
    .prepare(
      "INSERT INTO community_name_history(user,name,changed) VALUES(?,?,?)",
    )
    .run(expiredId, "Expired-Display-" + marker, Date.now() - 91 * 86_400_000);
  expect(
    administrativePlayerSearch(req(), {
      query: "Expired-Display-" + marker,
    }).players,
  ).toHaveLength(0);

  for (let index = 0; index < 32; index++)
    db()
      .prepare("INSERT INTO players(id,name,seen,mute,ban) VALUES(?,?,?,?,?)")
      .run(
        `page-${marker}-${String(index).padStart(2, "0")}`,
        `Batch-${marker}-${index}`,
        Date.now() - index,
        0,
        0,
      );
  const first = administrativePlayerSearch(req(), { query: "Batch-" + marker });
  expect(first.players).toHaveLength(30);
  expect(first.next).not.toBeNull();
  const second = administrativePlayerSearch(req(), {
    query: "Batch-" + marker,
    before: first.next,
  });
  expect(second.players).toHaveLength(2);
  expect(
    second.players.some((player) =>
      first.players.some((row) => row.id === player.id),
    ),
  ).toBe(false);
  expect(() => administrativePlayerSearch(req(), { query: "x" })).toThrow(
    "2–60 characters",
  );
  expect(() =>
    administrativePlayerSearch(req(), {
      query: "Batch-" + marker,
      before: { seen: -1, id: "bad" },
    }),
  ).toThrow("cursor");
  expect(
    (await request("admin-player-search", undefined, { query: "Batch" }, false))
      .status,
  ).toBe(403);
});
