// Run with Bun. Synthetic isolated SQLite benchmark; no production data is read or changed.
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(":memory:");
db.exec(
  `CREATE TABLE player_chat_room_messages(id INTEGER PRIMARY KEY,room TEXT,user TEXT,created INTEGER);`,
);
const insert = db.prepare(
  "INSERT INTO player_chat_room_messages VALUES(?,?,?,?)",
);
db.exec("BEGIN");
for (let i = 1; i <= 100000; i++)
  insert.run(i, "room" + (i % 100), "user" + (i % 300), i);
db.exec("COMMIT");
const query = db.prepare(
  "SELECT count(*) AS n FROM (SELECT created FROM player_chat_room_messages WHERE user=? ORDER BY id DESC LIMIT 5) WHERE created>?",
);
function median(values: number[]) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}
function run() {
  const samples = [];
  for (let batch = 0; batch < 7; batch++) {
    const start = performance.now();
    for (let i = 0; i < 1000; i++) query.get("user" + (i % 300), 0);
    samples.push(performance.now() - start);
  }
  return median(samples);
}
const before = run();
db.exec(
  "CREATE INDEX player_chat_room_user ON player_chat_room_messages(user,id DESC)",
);
const after = run();
console.log(
  JSON.stringify(
    {
      environment:
        "Bun node:sqlite, in-memory, 100000 synthetic messages, 300 users; median of seven 1000-query batches",
      beforeMs: before,
      afterMs: after,
      improvementPercent: ((before - after) / before) * 100,
      plan: db
        .prepare(
          "EXPLAIN QUERY PLAN SELECT created FROM player_chat_room_messages WHERE user=? ORDER BY id DESC LIMIT 5",
        )
        .all("user1"),
    },
    null,
    2,
  ),
);
