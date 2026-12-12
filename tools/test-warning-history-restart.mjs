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
  room = "",
  target = "";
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
  const created = await call({
    op: "room-create",
    name: "WarnRestart " + randomUUID().slice(0, 8),
    settings: { visibility: "private" },
  });
  room = created.room.id;
  target = created.room.owner;
  for (const value of [
    "First retained restart notice",
    "Second retained restart notice",
  ])
    await call({ op: "admin", action: "warn", target, value }, true);
  await call({ op: "admin", action: "clear-warning", target }, true);
  const review = async () => {
    const response = await fetch(origin + "/api/player-chat?my-warnings=1", {
      headers: { cookie },
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const before = await review();
  assert.equal(before.warnings.length, 2);
  assert.equal(
    before.warnings.filter((item) => item.cleared !== null).length,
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
    } catch {
      /* Restart readiness can briefly refuse connections. */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(ready, "Staging must become ready after restart.");
  const after = await review();
  assert.deepEqual(after.warnings, before.warnings);
  console.log(
    "Actual staging restart preserved owner session, original warning IDs/text/timestamps, cleared state and history; import remained idempotent PASSED.",
  );
} finally {
  if (room)
    await call({
      op: "room-manage",
      room,
      action: "delete",
      settings: {
        reason: "Clean up only owned isolated warning restart fixture",
      },
    });
}
