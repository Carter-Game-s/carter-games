// @vitest-environment node
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { db, session, post, registerAccount } from "@/lib/player-chat/server";
import {
  createRoom,
  listRooms,
  roomHistory,
  postRoomMessage,
  joinRoom,
  leaveRoom,
  createInvite,
  acceptInvite,
  manageRoom,
  roomInfo,
  roomPreference,
} from "@/lib/player-chat/rooms";
import { issueRestriction } from "@/lib/player-chat/policy";
import { randomUUID } from "node:crypto";
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  db();
});
beforeEach(() => {
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "1");
  db().exec(
    "DELETE FROM community_restrictions; UPDATE players SET mute=0,ban=0;UPDATE room_controls SET locked=0;",
  );
});
const player = () => session("");
const room = (owner: ReturnType<typeof player>, visibility = "public") =>
  createRoom(owner, "Room " + randomUUID().slice(0, 8), { visibility });
const send = (user: ReturnType<typeof player>, id: string) =>
  postRoomMessage(user, id, "Message " + randomUUID(), randomUUID());
const settings = (target?: string) => ({
  reason: "Reviewed test action",
  target,
});
it("protects private discovery, history, member details and direct sends", () => {
  const owner = player(),
    outsider = player(),
    r = room(owner, "private");
  send(owner, r.id);
  expect(listRooms(outsider).some((x) => x.id === r.id)).toBe(false);
  expect(() => roomHistory(outsider, r.id)).toThrow("Membership");
  expect(() => roomInfo(outsider, r.id)).toThrow("Membership");
  expect(() => send(outsider, r.id)).toThrow("Membership");
  expect(roomHistory(owner, r.id)).toHaveLength(1);
});
it("keeps pending reports visible ahead of newer resolved report history", () => {
  const owner = player();
  const r = room(owner);
  const insert = db().prepare(
    `INSERT INTO community_room_reports(room,message,reporter,target,text,reason,created,status,resolution)
     VALUES(?,?,?,?,?,?,?,'resolved','Reviewed')`,
  );
  for (let index = 0; index < 50; index++)
    insert.run(
      r.id,
      index + 1,
      `reporter-${index}`,
      owner.id,
      `evidence-${index}`,
      "Resolved test report",
      Date.now() - 50 + index,
    );
  db()
    .prepare(
      `INSERT INTO community_room_reports(room,message,reporter,target,text,reason,created,status)
       VALUES(?,?,?,?,?,?,?,'pending')`,
    )
    .run(
      r.id,
      100,
      "pending-reporter",
      owner.id,
      "Pending evidence",
      "Needs review",
      Date.now(),
    );

  const result = roomInfo(owner, r.id);
  expect(result.reports).toHaveLength(50);
  expect(result.reports[0]).toMatchObject({
    message: 100,
    reason: "Needs review",
    status: "pending",
  });
});
it("stores invitation hashes, enforces uses/expiration/revocation, and persists membership", () => {
  const owner = player(),
    first = player(),
    second = player(),
    r = room(owner, "invite");
  const invite = createInvite(owner, r.id, { minutes: 15, uses: 1 });
  expect(
    db()
      .prepare("SELECT 1 FROM community_room_invites WHERE token_hash=?")
      .get(invite.token),
  ).toBeUndefined();
  expect(acceptInvite(first, invite.token).memberRole).toBe("member");
  expect(() => acceptInvite(first, invite.token)).toThrow("used up");
  expect(() => acceptInvite(second, invite.token)).toThrow("used up");
  expect(roomHistory(first, r.id)).toEqual([]);
  send(first, r.id);
  const expired = createInvite(owner, r.id, { minutes: 15, uses: 2 });
  db()
    .prepare("UPDATE community_room_invites SET expires=0 WHERE id=?")
    .run(expired.id);
  expect(() => acceptInvite(second, expired.token)).toThrow("expired");
  const revoked = createInvite(owner, r.id, { minutes: 15, uses: 2 });
  manageRoom(owner, r.id, "revoke-invite", {
    ...settings(),
    invite: revoked.id,
  });
  expect(() => acceptInvite(second, revoked.token)).toThrow("revoked");
});
it("enforces limits, transfer, leaving and archiving without deleting history", () => {
  const owner = player(),
    member = player(),
    third = player(),
    r = room(owner);
  joinRoom(member, r.id);
  manageRoom(owner, r.id, "settings", { ...settings(), memberLimit: 2 });
  expect(() => joinRoom(third, r.id)).toThrow("full");
  send(owner, r.id);
  expect(() => leaveRoom(owner, r.id)).toThrow("Transfer ownership");
  manageRoom(owner, r.id, "transfer", settings(member.id));
  expect(roomInfo(member, r.id).room.owner).toBe(member.id);
  expect(() =>
    manageRoom(owner, r.id, "settings", {
      ...settings(),
      description: "unauthorized",
    }),
  ).toThrow("permission");
  leaveRoom(owner, r.id);
  manageRoom(member, r.id, "archive", settings());
  expect(() => send(member, r.id)).toThrow("archived");
  expect(roomHistory(member, r.id)).toHaveLength(1);
  manageRoom(member, r.id, "delete", settings());
  expect(() => roomHistory(member, r.id)).toThrow("unavailable");
  expect(
    Number(
      db()
        .prepare(
          "SELECT count(*) AS n FROM player_chat_room_messages WHERE room=?",
        )
        .get(r.id)?.n,
    ),
  ).toBe(1);
});
it("scopes room moderation, blocks hierarchy attacks and retains overlapping platform sanctions", () => {
  const owner = player(),
    mod = player(),
    member = player(),
    otherOwner = player(),
    a = room(owner),
    b = room(otherOwner);
  joinRoom(mod, a.id);
  joinRoom(member, a.id);
  joinRoom(member, b.id);
  manageRoom(owner, a.id, "moderator", settings(mod.id));
  expect(() => manageRoom(mod, b.id, "pause", settings())).toThrow(
    "permission",
  );
  expect(() => manageRoom(mod, a.id, "moderator", settings(member.id))).toThrow(
    "permission",
  );
  expect(() => manageRoom(mod, a.id, "ban", settings(owner.id))).toThrow(
    "protected",
  );
  manageRoom(mod, a.id, "mute", { ...settings(member.id), minutes: 15 });
  expect(() => send(member, a.id)).toThrow("restricted");
  expect(() => send(member, b.id)).not.toThrow();
  issueRestriction("key-administrator", {
    kind: "mute",
    scope: "platform",
    target: member.id,
    reason: "Platform review",
    minutes: 15,
  });
  expect(() => send(member, b.id)).toThrow("restricted");
  const local = db()
    .prepare(
      "SELECT id FROM community_restrictions WHERE actor=? AND kind='mute'",
    )
    .get(mod.id);
  manageRoom(owner, a.id, "revoke", { ...settings(), restriction: local?.id });
  expect(() => send(member, a.id)).toThrow("restricted");
});
it("does not allow local owners to revoke platform-issued room restrictions", () => {
  const owner = player(),
    r = room(owner);
  const id = issueRestriction("key-administrator", {
    kind: "pause",
    scope: "rooms",
    rooms: [r.id],
    reason: "Platform investigation",
    minutes: 15,
  });
  expect(() =>
    manageRoom(owner, r.id, "revoke", { ...settings(), restriction: id }),
  ).toThrow("Platform-issued");
  expect(() => send(owner, r.id)).toThrow("paused");
});
it("enforces per-member capabilities and prevents permissions from escalating through role assignment", () => {
  const owner = player(),
    member = player(),
    target = player(),
    r = room(owner);
  joinRoom(member, r.id);
  joinRoom(target, r.id);
  manageRoom(owner, r.id, "permission", {
    ...settings(member.id),
    permission: "links",
    allowed: false,
  });
  expect(() =>
    postRoomMessage(member, r.id, "https://example.com", randomUUID()),
  ).toThrow("Links are disabled");
  manageRoom(owner, r.id, "permission", {
    ...settings(member.id),
    permission: "moderators",
    allowed: true,
  });
  expect(() =>
    manageRoom(member, r.id, "moderator", settings(target.id)),
  ).toThrow("do not possess");
});
it("does not let main-only restrictions affect new room creation or scoped slow mode affect another room", () => {
  const owner = player(),
    r = room(owner),
    other = room(owner);
  issueRestriction("reviewer", {
    kind: "slow",
    scope: "rooms",
    rooms: [r.id],
    seconds: 10,
    minutes: 15,
    reason: "Room slow mode",
  });
  send(owner, other.id);
  expect(() => send(owner, r.id)).not.toThrow();
  expect(() => send(owner, r.id)).toThrow("Slow mode");
  issueRestriction("reviewer", {
    kind: "ban",
    scope: "main",
    target: owner.id,
    reason: "Main review",
    minutes: 15,
  });
  expect(() => room(owner)).not.toThrow();
  expect(() => post(owner, "Blocked main", randomUUID())).toThrow("restricted");
});
it("keeps platform moderator accounts protected from local moderator sanctions", () => {
  const owner = player(),
    staff = player(),
    r = room(owner);
  joinRoom(staff, r.id);
  registerAccount(
    staff.id,
    "Review" + randomUUID().slice(0, 6),
    "Unit test password only",
  );
  db()
    .prepare(
      "UPDATE player_accounts SET role='community_moderator' WHERE user=?",
    )
    .run(staff.id);
  expect(() => manageRoom(owner, r.id, "ban", settings(staff.id))).toThrow(
    "higher-ranking",
  );
});
it("supports persistent notification/favorite preferences and disables private creation until its safe rollout", () => {
  const owner = player(),
    member = player(),
    r = room(owner);
  roomPreference(member, r.id, { favorite: true, notify: false, read: true });
  expect(listRooms(member).find((x) => x.id === r.id)).toMatchObject({
    favorite: 1,
    notify: 0,
    memberRole: "member",
  });
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "0");
  expect(() => room(owner, "private")).toThrow("not enabled");
  expect(() =>
    manageRoom(owner, r.id, "settings", {
      ...settings(),
      visibility: "private",
    }),
  ).toThrow("not enabled");
});

it("does not leak private-room pause metadata while still enforcing hidden restrictions", async () => {
  const { communityState, communityOverview } =
    await import("@/lib/player-chat/policy");
  const owner = player(),
    outsider = player(),
    r = room(owner, "private");
  const id = issueRestriction("reviewer", {
    kind: "pause",
    scope: "rooms",
    rooms: [r.id],
    reason: "Private room safety review",
    minutes: 15,
  });
  expect(
    communityState(outsider.id).restrictions.some((item) => item.id === id),
  ).toBe(false);
  expect(
    communityOverview(false).restrictions.some((item) => item.id === id),
  ).toBe(false);
  expect(
    communityState(owner.id).restrictions.some((item) => item.id === id),
  ).toBe(true);
  expect(() =>
    postRoomMessage(owner, r.id, "Cannot bypass hidden policy", randomUUID()),
  ).toThrow("paused");
  acceptInvite(outsider, createInvite(owner, r.id, {}).token);
  expect(
    communityState(outsider.id).restrictions.some((item) => item.id === id),
  ).toBe(true);
});

it("uses explicit issuing authority rather than account role names to protect platform sanctions", () => {
  const owner = player(),
    administrator = player(),
    r = room(owner);
  const restriction = issueRestriction(administrator.id, {
    kind: "pause",
    scope: "rooms",
    rooms: [r.id],
    reason: "Platform authority review",
    minutes: 15,
  });
  expect(() =>
    manageRoom(owner, r.id, "revoke", { ...settings(), restriction }),
  ).toThrow("Platform-issued");
  joinRoom(administrator, r.id);
  expect(() =>
    manageRoom(administrator, r.id, "revoke", { ...settings(), restriction }),
  ).toThrow("permission");
  expect(() =>
    manageRoom({ ...administrator, platformAdmin: true }, r.id, "revoke", {
      ...settings(),
      restriction,
    }),
  ).not.toThrow();
});

it("retains private read enforcement when private creation is disabled for rollback compatibility", () => {
  const owner = player(),
    member = player(),
    outsider = player(),
    r = room(owner, "private");
  acceptInvite(member, createInvite(owner, r.id, {}).token);
  send(owner, r.id);
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "0");
  expect(roomHistory(member, r.id)).toHaveLength(1);
  expect(() => roomHistory(outsider, r.id)).toThrow("Membership");
  expect(() => room(outsider, "private")).toThrow("not enabled");
});
