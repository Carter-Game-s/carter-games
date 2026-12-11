// Real loopback HTTP comparison; read-only except normal authorized access audit entries.
import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const origin = process.env.COMMUNITY_TEST_URL || "http://127.0.0.1:3190";
assert(["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname));
const key = (
  await readFile(
    process.env.COMMUNITY_TEST_ADMIN_KEY_FILE ||
      "/tmp/carter-community-stage-key",
    "utf8",
  )
).trim();
async function call(action, target) {
  const start = performance.now();
  const response = await fetch(origin + "/api/player-chat", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "X-Player-Moderator-Key": key,
    },
    body: JSON.stringify({ op: "admin", action, target, value: {} }),
  });
  const body = await response.text();
  assert(response.ok);
  return {
    ms: performance.now() - start,
    bytes: Buffer.byteLength(body),
    data: JSON.parse(body),
  };
}
const room = (await call("admin-rooms")).data.rooms[0];
assert(room, "Create an isolated staging room before benchmarking.");
const output = {
  environment:
    "VPS loopback, existing staging SQLite, unthrottled HTTP, five warm serial samples per endpoint; not an internet/mobile benchmark",
  before: [],
  after: [],
};
await call("room-inspect", room.id);
await call("admin-room-inspect", room.id);
for (let i = 0; i < 5; i++) {
  for (const [field, action] of [
    ["before", "room-inspect"],
    ["after", "admin-room-inspect"],
  ]) {
    const { ms, bytes } = await call(action, room.id);
    output[field].push({ ms, bytes });
  }
}
for (const field of ["before", "after"]) {
  output[field + "MedianMs"] = output[field]
    .map((x) => x.ms)
    .sort((a, b) => a - b)[2];
  output[field + "MedianBytes"] = output[field]
    .map((x) => x.bytes)
    .sort((a, b) => a - b)[2];
}
await writeFile(
  process.env.COMMUNITY_BENCHMARK_OUTPUT ||
    "/tmp/carter-admin-inspection-benchmark.json",
  JSON.stringify(output, null, 2),
);
console.log(
  JSON.stringify({
    beforeMedianMs: output.beforeMedianMs,
    afterMedianMs: output.afterMedianMs,
    beforeMedianBytes: output.beforeMedianBytes,
    afterMedianBytes: output.afterMedianBytes,
  }),
);
