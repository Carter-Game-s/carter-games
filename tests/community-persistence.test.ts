// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
it("preserves restrictions and audit records across separate application processes", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "carter-policy-"));
  const file = path.join(directory, "test.sqlite");
  const policy = JSON.stringify(path.resolve("src/lib/player-chat/policy.ts"));
  const server = JSON.stringify(path.resolve("src/lib/player-chat/server.ts"));
  const env = { ...process.env, PLAYER_CHAT_DB: file };
  try {
    execFileSync(
      "bun",
      [
        "--eval",
        `import {issueRestriction} from ${policy};issueRestriction("reviewer",{kind:"pause",scope:"platform",reason:"Persistence test",minutes:null});`,
      ],
      { env },
    );
    const result = execFileSync(
      "bun",
      [
        "--eval",
        `import {communityState,assertCommunityAction} from ${policy};import {session,db} from ${server};const u=session("");let blocked=false;try{assertCommunityAction(u,"send")}catch{blocked=true};console.log(JSON.stringify({blocked,count:communityState(u.id).restrictions.length,audit:db().prepare("SELECT count(*) AS n FROM community_audit").get().n}));`,
      ],
      { env, encoding: "utf8" },
    );
    expect(JSON.parse(result)).toEqual({ blocked: true, count: 1, audit: 1 });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("runs the deployment migration gate without opening a stream or exposing configuration", () => {
  const output = execFileSync(
    "bun",
    [path.resolve("infra/production/migrate-community.ts")],
    { env: { ...process.env, PLAYER_CHAT_DB: ":memory:" }, encoding: "utf8" },
  );
  expect(output.trim()).toBe("Community migration and integrity check passed.");
});
