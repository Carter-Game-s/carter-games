// @vitest-environment node
import { expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import {
  db,
  session,
  subscribe,
  selectRoomConnection,
} from "@/lib/player-chat/server";
import { issueSession } from "@/lib/player-chat/auth";
import { createRoom, roomHistory } from "@/lib/player-chat/rooms";
import { purgeChat } from "@/lib/player-chat/purge";

it("delivers a large room purge without losing the connection and excludes deleted messages after reconnect", async () => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "1");
  const user = session("");
  const room = createRoom(user, "Large purge", { visibility: "private" });
  const token = issueSession(user.id);
  const controller = new AbortController();
  const request = new Request(
    "http://localhost/api/player-chat?protocol=rooms-v2&batch=1",
    {
      headers: { cookie: `player-chat-id=${token}` },
      signal: controller.signal,
    },
  );
  const reader = subscribe(user, request).body!.getReader();
  const decoder = new TextDecoder();
  const snapshot = JSON.parse(
    decoder
      .decode((await reader.read()).value)
      .split("data: ")[1]
      .trim(),
  );
  selectRoomConnection(user, request, snapshot.connection, room.id);
  const insert = db().prepare(
    "INSERT INTO player_chat_room_messages(room,user,nonce,name,text,created) VALUES(?,?,?,?,?,?)",
  );
  db().exec("BEGIN");
  for (let i = 0; i < 5000; i++)
    insert.run(room.id, user.id, randomUUID(), user.name, "message", 100 + i);
  db().exec("COMMIT");
  const selection = {
    scope: "room",
    room: room.id,
    user: user.id,
    limit: 5000,
  };
  const preview = purgeChat(selection, "admin", true, false);
  expect(preview.count).toBe(5000);
  purgeChat(
    {
      ...selection,
      snapshot: preview.snapshot,
      reason: "Remove verified spam messages",
      confirm: true,
    },
    "admin",
    true,
    true,
  );
  let received = 0;
  while (received < 5000) {
    const frame = decoder.decode((await reader.read()).value);
    if (!frame.startsWith("event: room-messages-deleted")) continue;
    const payload = JSON.parse(frame.split("data: ")[1].trim());
    received += payload.messages.length;
  }
  expect(received).toBe(5000);
  expect(roomHistory(user, room.id)).toHaveLength(0);
  controller.abort();
  const reconnect = new AbortController();
  const next = new Request(
    "http://localhost/api/player-chat?protocol=rooms-v2&batch=1",
    {
      headers: { cookie: `player-chat-id=${token}` },
      signal: reconnect.signal,
    },
  );
  const nextReader = subscribe(user, next).body!.getReader();
  const nextSnapshot = JSON.parse(
    decoder
      .decode((await nextReader.read()).value)
      .split("data: ")[1]
      .trim(),
  );
  selectRoomConnection(user, next, nextSnapshot.connection, room.id);
  expect(roomHistory(user, room.id)).toHaveLength(0);
  reconnect.abort();
});
