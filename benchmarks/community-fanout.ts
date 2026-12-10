export {};
// Isolated synthetic fan-out benchmark. Never open production data.
process.env.PLAYER_CHAT_DB = ":memory:";
const { db } = await import("../src/lib/player-chat/server");
const { assertCommunityAction, blockedCommunityRecipients } =
  await import("../src/lib/player-chat/policy");
const users = Array.from({ length: 280 }, (_, i) => ({ id: `bench-${i}` }));
db().exec("BEGIN");
for (const [i, user] of users.entries())
  db()
    .prepare("INSERT INTO players(id,name,seen) VALUES(?,?,0)")
    .run(user.id, "Bench" + i);
db().exec("COMMIT");
function median(values: number[]) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}
function run(check: () => void) {
  const values = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    for (let n = 0; n < 100; n++) check();
    values.push(performance.now() - start);
  }
  return median(values);
}
const beforeMs = run(() => {
  for (const u of users) assertCommunityAction(u, "access", "");
});
const afterMs = run(() => {
  const denied = blockedCommunityRecipients(
    users.map((u) => u.id),
    "",
  );
  for (const u of users)
    if (denied.has(u.id)) throw new Error("Unexpected restriction");
});
console.log(
  JSON.stringify({
    afterMs,
    improvementPercent: ((beforeMs - afterMs) / beforeMs) * 100,
    environment:
      "in-memory SQLite, 280 connected synthetic identities, median of five 100-broadcast batches",
    beforeMs,
  }),
);
