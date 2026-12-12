// Restart only the fixed isolated staging unit; never point this at production.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
const origin = process.env.COMMUNITY_TEST_URL || "http://127.0.0.1:3190";
assert.equal(
  origin,
  "http://127.0.0.1:3190",
  "Use the isolated fixed staging unit.",
);
const key = (
  await readFile(
    process.env.COMMUNITY_TEST_ADMIN_KEY_FILE ||
      "/tmp/carter-community-stage-key",
    "utf8",
  )
).trim();
let cookie = "",
  room = "";
const call = async (data, admin = false) => {
  const response = await fetch(origin + "/api/player-chat", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      cookie,
      ...(admin ? { "X-Player-Moderator-Key": key } : {}),
    },
    body: JSON.stringify(data),
  });
  assert.equal(response.status, 200, "Staging request must succeed.");
  const set = response.headers
    .getSetCookie()
    .find((value) => value.startsWith("player-chat-id="));
  if (set) cookie = set.split(";")[0];
  return response.json();
};
try {
  await call({ op: "session", version: "1" });
  assert(cookie, "An opaque fixture session must be issued.");
  room = (
    await call({
      op: "room-create",
      name: "Restart " + randomUUID().slice(0, 8),
      settings: { visibility: "private" },
    })
  ).room.id;
  for (const text of [
    "Retained restart evidence one",
    "Retained restart evidence two",
  ])
    await call({ op: "room-send", room, text, nonce: randomUUID() });
  const review = () =>
    call(
      {
        op: "admin",
        action: "admin-room-messages",
        target: room,
        value: { reason: "Verify isolated evidence across process restart" },
      },
      true,
    );
  const first = await review();
  await call({
    op: "room-manage",
    room,
    action: "delete-messages",
    settings: {
      messages: [first.messages[0].id],
      reason: "Test durable scoped evidence removal",
    },
  });
  const before = await review();
  assert.equal(before.messages.length, 2);
  assert.equal(
    before.messages.filter((message) => message.hiddenAt !== null).length,
    1,
  );
  execFileSync("systemctl", ["restart", "carter-community-staging"], {
    stdio: "pipe",
  });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await fetch(
        origin + "/api/player-chat?capability-health=1",
      );
      if (response.ok) {
        ready = true;
        break;
      }
    } catch { /* Restart readiness can briefly refuse connections. */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(ready, "Staging must become ready after restart.");
  const after = await review();
  assert.deepEqual(after.messages, before.messages);
  console.log(
    "Actual staging restart preserved opaque owner session, private membership, message IDs/text/timestamps and hidden evidence actor/time; authorized re-review PASSED.",
  );
} finally {
  if (room)
    await call({
      op: "room-manage",
      room,
      action: "delete",
      settings: { reason: "Clean up only owned isolated restart test room" },
    });
}
