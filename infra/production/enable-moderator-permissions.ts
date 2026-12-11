// Run only after CI, deployment and live health verification. No moderator key is needed.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { db } from "../../src/lib/player-chat/server";
const expected = process.argv[2];
if (!/^[a-f0-9]{40}$/.test(expected ?? ""))
  throw new Error("Supply the verified production revision.");
if (!existsSync("/opt/carter-games-production/current"))
  throw new Error("Run from the current verified production release.");
const current = realpathSync("/opt/carter-games-production/current");
if (
  realpathSync(process.cwd()) !== current ||
  readFileSync(current + "/.release-revision", "utf8").trim() !== expected
)
  throw new Error("Run from the current verified production release.");
const response = await fetch(
  "http://127.0.0.1:3100/api/player-chat?capability-health=1",
  { signal: AbortSignal.timeout(5000) },
);
const health = await response.json();
if (!response.ok || health.protocol !== "moderator-capabilities-v1")
  throw new Error(
    "The running service does not enforce moderator capabilities.",
  );
const database = db();
database.exec("BEGIN IMMEDIATE");
try {
  const ready = database
    .prepare(
      "SELECT value FROM community_moderation_meta WHERE key='permission-management-ready'",
    )
    .get();
  if (ready?.value !== 1) {
    database
      .prepare(
        "UPDATE community_moderation_meta SET value=1 WHERE key='permission-management-ready'",
      )
      .run();
    database
      .prepare(
        "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES('deployment-operator','moderator-permissions-enabled','platform','Verified capability-enforcing production release',?,?)",
      )
      .run(Date.now(), JSON.stringify({ revision: expected }));
  }
  database.exec("COMMIT");
} catch (error) {
  database.exec("ROLLBACK");
  throw error;
}
database.close();
console.log("Verified moderator capability management enabled.");
