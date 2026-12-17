// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import { beforeAll, expect, it, vi } from "vitest";
import { db, review, administrativeReportPage } from "@/lib/player-chat/server";

const key = "a".repeat(64);
const admin = () =>
  new Request("https://example.test/api/player-chat", {
    headers: {
      "X-Player-Moderator-Key": key,
    },
  });

beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
  db();
});

it("paginates report records with a stable status, priority and id cursor", () => {
  const marker = randomUUID();
  const insert = db().prepare(
    "INSERT INTO reports(reporter,user,message,text,reason,created,resolved) VALUES(?,?,?,?,?,?,?)",
  );
  for (let index = 0; index < 80; index++) {
    const resolved = index < 45 ? 0 : index < 65 ? 1 : 2;
    insert.run(
      `reporter-${marker}-${index}`,
      `target-${index}`,
      900_000 + index,
      `Evidence ${index}`,
      `Report ${marker}`,
      Date.now() - index,
      resolved,
    );
  }
  const priority = db().prepare(
    "INSERT INTO report_priority(id,level) VALUES(?,1)",
  );
  const inserted = db()
    .prepare("SELECT id FROM reports WHERE reason=? ORDER BY id")
    .all(`Report ${marker}`) as Array<{ id: number }>;
  for (const { id } of inserted.slice(0, 25)) priority.run(id);

  const first = review();
  expect(first.reports).toHaveLength(65);
  expect(first.reportsNext).not.toBeNull();
  const second = administrativeReportPage(admin(), first.reportsNext);
  expect(second.reports).toHaveLength(15);
  expect(second.next).toBeNull();
  const ids = [...first.reports, ...second.reports].map((row) => row.id);
  expect(new Set(ids).size).toBe(80);
  expect(
    [...first.reports, ...second.reports].map((row) => [
      row.resolved,
      -row.priority,
      -row.id,
    ]),
  ).toEqual(
    [...first.reports, ...second.reports]
      .map((row) => [row.resolved, -row.priority, -row.id])
      .toSorted(
        (left, right) =>
          left[0] - right[0] || left[1] - right[1] || left[2] - right[2],
      ),
  );
});

it("rejects cursors and direct reads from non-administrators", () => {
  expect(() =>
    administrativeReportPage(new Request("https://example.test"), null),
  ).toThrow("Report review permission required");
  expect(() =>
    administrativeReportPage(admin(), { resolved: 0, priority: 2, id: 1 }),
  ).toThrow("Invalid report cursor");
});
