// @vitest-environment node
import { randomUUID } from "node:crypto";
import { beforeAll, expect, it, vi } from "vitest";
import { db, report, session } from "@/lib/player-chat/server";
import {
  acceptInvite,
  createInvite,
  createRoom,
  reportRoomMessage,
  roomInfo,
} from "@/lib/player-chat/rooms";

beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "1");
  db();
});

it("rejects self-reports and reports a global message only once", () => {
  const sender = session(""),
    reporter = session("");
  const message = Number(
    db()
      .prepare(
        "INSERT INTO messages(user,nonce,name,text,created,announcement) VALUES(?,?,?,?,?,0)",
      )
      .run(
        sender.id,
        randomUUID(),
        sender.name,
        "Flagged global text",
        Date.now(),
      ).lastInsertRowid,
  );
  expect(() => report(sender, message, "Reason")).toThrow("another player");
  expect(report(reporter, message, "Reason")).toBe(true);
  expect(report(reporter, message, "Repeated reason")).toBe(false);
  expect(
    db()
      .prepare("SELECT count(*) AS count FROM reports WHERE message=?")
      .get(message)?.count,
  ).toBe(1);
});

it("rejects room self-reports and returns duplicate state while preserving evidence", () => {
  const owner = session(""),
    reporter = session(""),
    room = createRoom(owner, "Report " + owner.id.slice(0, 8), {
      visibility: "private",
    });
  acceptInvite(reporter, createInvite(owner, room.id, {}).token);
  const ownMessage = Number(
    db()
      .prepare(
        "INSERT INTO player_chat_room_messages(room,user,name,text,created,nonce) VALUES(?,?,?,?,?,?)",
      )
      .run(
        room.id,
        reporter.id,
        reporter.name,
        "Own room message",
        Date.now(),
        randomUUID(),
      ).lastInsertRowid,
  );
  const message = Number(
    db()
      .prepare(
        "INSERT INTO player_chat_room_messages(room,user,name,text,created,nonce) VALUES(?,?,?,?,?,?)",
      )
      .run(
        room.id,
        owner.id,
        owner.name,
        "Reported room text",
        Date.now(),
        randomUUID(),
      ).lastInsertRowid,
  );
  expect(() =>
    reportRoomMessage(reporter, room.id, ownMessage, "Reason"),
  ).toThrow("another room member");
  expect(reportRoomMessage(reporter, room.id, message, "Room reason")).toBe(
    true,
  );
  expect(
    reportRoomMessage(reporter, room.id, message, "Duplicate reason"),
  ).toBe(false);
  expect(
    db()
      .prepare(
        "SELECT count(*) AS count FROM community_room_reports WHERE room=? AND message=? AND text=?",
      )
      .get(room.id, message, "Reported room text")?.count,
  ).toBe(1);
  expect(
    roomInfo(owner, room.id).reports.find(
      (report) => report.message === message,
    ),
  ).toMatchObject({ targetName: owner.name, status: "pending" });
});
