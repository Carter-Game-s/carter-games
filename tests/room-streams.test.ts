// @vitest-environment node
import { expect, it, vi } from "vitest";
import {
  session,
  subscribe,
  selectRoomConnection,
  db,
  connectedPlayerIds,
} from "@/lib/player-chat/server";
import { issueSession } from "@/lib/player-chat/auth";
import {
  acceptInvite,
  createInvite,
  createRoom,
  manageRoom,
  postRoomMessage,
  roomHistory,
} from "@/lib/player-chat/rooms";
import { randomUUID } from "node:crypto";
import { purgeChat } from "@/lib/player-chat/purge";
it("keeps private messages out of outsider streams and revokes live access on a room ban", async () => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "1");
  const owner = session(""),
    outsider = session(""),
    room = createRoom(owner, "Stream privacy", { visibility: "private" });
  const observers: {
    controller: AbortController;
    request: Request;
    connection: string;
    frames: string[];
    task: Promise<void>;
  }[] = [];
  const decoder = new TextDecoder();
  try {
    for (const user of [owner, outsider]) {
      const controller = new AbortController(),
        token = issueSession(user.id),
        request = new Request(
          "http://localhost/api/player-chat?protocol=rooms-v2" +
            (user.id === owner.id ? "&batch=1" : ""),
          {
            headers: { cookie: `player-chat-id=${token}` },
            signal: controller.signal,
          },
        );
      const response = subscribe(user, request),
        reader = response.body!.getReader(),
        first = decoder.decode((await reader.read()).value);
      const snapshot = JSON.parse(first.split("data: ")[1].trim()) as {
        connection: string;
      };
      const frames: string[] = [];
      const task = (async () => {
        for (;;) {
          const value = await reader.read();
          if (value.done) return;
          frames.push(decoder.decode(value.value));
        }
      })();
      observers.push({
        controller,
        request,
        connection: snapshot.connection,
        frames,
        task,
      });
    }
    selectRoomConnection(
      owner,
      observers[0].request,
      observers[0].connection,
      room.id,
    );
    expect(() =>
      selectRoomConnection(
        outsider,
        observers[1].request,
        observers[1].connection,
        room.id,
      ),
    ).toThrow("Membership");
    postRoomMessage(owner, room.id, "Private original", randomUUID());
    await new Promise((r) => setTimeout(r, 20));
    expect(observers[0].frames.join("")).toContain("Private original");
    expect(observers[1].frames.join("")).not.toContain("Private original");
    acceptInvite(outsider, createInvite(owner, room.id, {}).token);
    selectRoomConnection(
      outsider,
      observers[1].request,
      observers[1].connection,
      room.id,
    );
    postRoomMessage(owner, room.id, "Authorized live exchange", randomUUID());
    await new Promise((r) => setTimeout(r, 20));
    expect(observers[1].frames.join("")).toContain("Authorized live exchange");
    const selected = Array.from(
      { length: 50 },
      (_, index) => "Batch " + index,
    ).map((text) =>
      Number(
        db()
          .prepare(
            "INSERT INTO player_chat_room_messages(room,user,name,text,created,nonce) VALUES(?,?,?,?,?,?)",
          )
          .run(
            room.id,
            owner.id,
            owner.name,
            text,
            Date.now() - 60000,
            randomUUID(),
          ).lastInsertRowid,
      ),
    );
    manageRoom(owner, room.id, "delete-messages", {
      messages: selected,
      reason: "Verified private batch removal",
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(observers[0].frames.join("")).toContain(
      "event: room-messages-deleted",
    );
    expect(observers[1].frames.join("")).not.toContain(
      "event: room-messages-deleted",
    );
    for (const message of selected)
      expect(observers[1].frames.join("")).toContain(`"message":${message}`);
    expect(connectedPlayerIds().has(outsider.id)).toBe(true);
    const large = Array.from({ length: 1000 }, (_, index) =>
      Number(db().prepare(
        "INSERT INTO player_chat_room_messages(room,user,name,text,created,nonce) VALUES(?,?,?,?,?,?)",
      ).run(room.id, owner.id, owner.name, "Purge fixture " + index, 100, randomUUID()).lastInsertRowid),
    );
    const selection = { scope: "room", room: room.id, to: 100 };
    const preview = purgeChat(selection, "test-admin", true, false);
    expect(preview.count).toBe(1000);
    purgeChat({ ...selection, snapshot: preview.snapshot, confirm: true, reason: "Test large purge safely" }, "test-admin", true, true);
    await new Promise((r) => setTimeout(r, 30));
    const legacy = observers[1].frames.join("");
    for (const id of large) expect(legacy).toContain(`"message":${id}`);
    expect(connectedPlayerIds().has(outsider.id)).toBe(true);
    expect(roomHistory(owner, room.id).some((message) => large.includes(message.id))).toBe(false);
    manageRoom(owner, room.id, "ban", {
      target: outsider.id,
      minutes: 15,
      reason: "Reviewed room ban",
    });
    postRoomMessage(owner, room.id, "After access revocation", randomUUID());
    await new Promise((r) => setTimeout(r, 20));
    expect(observers[1].frames.join("")).not.toContain(
      "After access revocation",
    );
    expect(() => roomHistory(outsider, room.id)).toThrow("restricted");
  } finally {
    for (const observer of observers) observer.controller.abort();
    await Promise.all(observers.map((observer) => observer.task));
  }
});
