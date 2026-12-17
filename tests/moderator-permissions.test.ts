// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import {
  db,
  session,
  registerAccount,
  moderate,
} from "@/lib/player-chat/server";
import { issueSession } from "@/lib/player-chat/auth";
import {
  moderatorPermissions,
  permissionRoster,
  permissionProfile,
  changeModeratorPermission,
} from "@/lib/player-chat/moderator-permissions";
import { permissionForModeratorAction } from "@/lib/player-chat/moderator-permission-types";
import { POST } from "@/app/api/player-chat/route";
const origin = "https://example.test",
  key = "f".repeat(64),
  password = "Fixture permission password 123";
const root = () =>
  new Request(origin, { headers: { "X-Player-Moderator-Key": key } });
function saved(mod = true) {
  const user = session("");
  registerAccount(user.id, "Person" + randomUUID().slice(0, 8), password);
  if (mod) moderate("community-role", user.id, "community_moderator");
  return user;
}
async function call(
  user: string,
  action: string,
  value?: unknown,
  target?: unknown,
  admin = false,
) {
  return POST(
    new Request(origin + "/api/player-chat", {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        cookie: `player-chat-id=${user}`,
        "X-Player-Moderator-Key": admin ? key : "",
      },
      body: JSON.stringify({
        op: "admin",
        action,
        value,
        target,
        viewerPermissions: ["*"],
        viewerRole: "admin",
      }),
    }),
  );
}
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
});
it("preserves existing moderator defaults and grants nothing to regular users/guests", () => {
  const mod = saved(),
    player = saved(false),
    guest = session("");
  expect(moderatorPermissions(mod.id)).toContain("users.mute");
  expect(moderatorPermissions(mod.id)).toContain("audit.view");
  expect(moderatorPermissions(player.id)).toEqual([]);
  expect(moderatorPermissions(guest.id)).toEqual([]);
  expect(permissionForModeratorAction("__proto__")).toBeUndefined();
  expect(permissionForModeratorAction("constructor")).toBeUndefined();
  expect(permissionForModeratorAction("ban")).toBeUndefined();
});
it("requires verified rollout before edits and full administrator access to all management helpers", () => {
  const user = saved();
  expect(() =>
    changeModeratorPermission(root(), {
      user: user.id,
      permission: "users.mute",
      allowed: false,
      reason: "A reviewed staff capability restriction.",
    }),
  ).toThrow("verified");
  for (const fn of [
    () => permissionRoster(new Request(origin), {}),
    () => permissionProfile(new Request(origin), user.id),
    () => changeModeratorPermission(new Request(origin), {}),
  ])
    expect(fn).toThrow("administrator");
  db()
    .prepare(
      "UPDATE community_moderation_meta SET value=1 WHERE key='permission-management-ready'",
    )
    .run();
});
it("persists independently revocable overrides, reasons/actors and an append-only audit", () => {
  const user = saved();
  let profile = changeModeratorPermission(root(), {
    user: user.id,
    permission: "users.mute",
    allowed: false,
    reason: "Mute authority restricted after human review.",
  });
  expect(profile.permissions).not.toContain("users.mute");
  expect(profile.permissions).toContain("users.warn");
  changeModeratorPermission(root(), {
    user: user.id,
    permission: "users.warn",
    allowed: false,
    reason: "Warnings require separate staff review.",
  });
  profile = changeModeratorPermission(root(), {
    user: user.id,
    permission: "users.mute",
    allowed: null,
    reason: "Restore only mute authority to role default.",
  });
  expect(profile.permissions).toContain("users.mute");
  expect(profile.permissions).not.toContain("users.warn");
  expect(
    db()
      .prepare(
        "SELECT count(*) AS n FROM community_audit WHERE action='moderator-permission-change' AND target=?",
      )
      .get(user.id)!.n,
  ).toBe(3);
});
it("enforces denials through real requests despite forged frontend permission state", async () => {
  const mod = saved(),
    target = saved(false),
    token = issueSession(mod.id);
  changeModeratorPermission(root(), {
    user: mod.id,
    permission: "users.warn",
    allowed: false,
    reason: "Restrict warnings for this moderator only.",
  });
  let response = await call(
    token,
    "warn",
    "A direct forged warning request",
    target.id,
  );
  expect(response.status).toBe(403);
  expect(
    db().prepare("SELECT 1 FROM player_warnings WHERE user=?").get(target.id),
  ).toBeUndefined();
  response = await call(
    token,
    "note",
    "A separately authorized internal note",
    target.id,
  );
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.viewerPermissions).not.toContain("users.warn");
  expect(body.viewerPermissions).toContain("users.note");
  changeModeratorPermission(root(), {
    user: mod.id,
    permission: "users.warn",
    allowed: true,
    reason: "Warning authority restored after review.",
  });
  expect(
    (await call(token, "warn", "A properly authorized warning", target.id))
      .status,
  ).toBe(200);
});
it("does not return report, message, note or player records without their capabilities", async () => {
  const mod = saved(),
    target = saved(false);
  const message = db()
    .prepare(
      "INSERT INTO messages(user,nonce,name,text,created) VALUES(?,?,?,?,?)",
    )
    .run(
      target.id,
      randomUUID(),
      target.name,
      "Private moderation evidence",
      Date.now(),
    );
  db()
    .prepare(
      "INSERT INTO reports(reporter,user,message,text,reason,created) VALUES(?,?,?,?,?,?)",
    )
    .run(
      mod.id,
      target.id,
      Number(message.lastInsertRowid),
      "Private moderation evidence",
      "spam",
      Date.now(),
    );
  db()
    .prepare("INSERT INTO player_notes(user,text,created) VALUES(?,?,?)")
    .run(target.id, "Private moderator note", Date.now());
  db()
    .prepare("INSERT INTO moderation(action,target,created) VALUES(?,?,?)")
    .run("mute", target.id, Date.now());
  for (const permission of [
    "reports.manage",
    "reports.priority",
    "messages.hide",
    "users.warn",
    "users.note",
    "users.mute",
    "users.unmute",
    "users.label",
    "audit.view",
  ] as const)
    changeModeratorPermission(root(), {
      user: mod.id,
      permission,
      allowed: false,
      reason: `Limit access to ${permission} records.`,
    });

  const response = await call(issueSession(mod.id), "");
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.reports).toEqual([]);
  expect(body.messages).toEqual([]);
  expect(body.notes).toEqual([]);
  expect(body.players).toEqual([]);
  expect(body.playerStats).toEqual([]);
  expect(body.restricted).toEqual([]);
  expect(body.audit).toEqual([]);
  expect(body.totals.openReports).toBe(0);
  expect(
    (await call(issueSession(mod.id), "admin-report-page", null)).status,
  ).toBe(403);
});
it("blocks every administrative request after dashboard denial and all privileges after demotion", async () => {
  const mod = saved(),
    target = saved(false),
    token = issueSession(mod.id);
  changeModeratorPermission(root(), {
    user: mod.id,
    permission: "dashboard",
    allowed: false,
    reason: "Temporarily revoke moderator dashboard access.",
  });
  expect((await call(token, "")).status).toBe(403);
  expect(
    (await call(token, "note", "Should remain denied", target.id)).status,
  ).toBe(403);
  changeModeratorPermission(root(), {
    user: mod.id,
    permission: "dashboard",
    allowed: null,
    reason: "Restore the dashboard after human review.",
  });
  moderate("community-role", mod.id, "player");
  expect(moderatorPermissions(mod.id)).toEqual([]);
  expect(
    (await call(token, "note", "Demotion must revoke access", target.id))
      .status,
  ).toBe(403);
});
it("prevents self grants, escalation, private-owner actions and peer sanctions", async () => {
  const mod = saved(),
    peer = saved(),
    token = issueSession(mod.id);
  for (const action of [
    "moderator-permission-set",
    "moderator-permission-roster",
    "moderator-permission-profile",
    "community-role",
    "case-list",
    "relationship-graph",
    "restriction-issue",
    "ban",
  ])
    expect(
      (
        await call(
          token,
          action,
          { user: mod.id, permission: "*", allowed: true },
          peer.id,
        )
      ).status,
    ).toBe(403);
  expect((await call(token, "mute", 15, peer.id)).status).toBe(403);
  expect(() =>
    changeModeratorPermission(root(), {
      user: mod.id,
      permission: "*",
      allowed: true,
      reason: "Must reject unrecognized broad permissions.",
    }),
  ).toThrow("Unknown");
});
it("allows report reopening under the existing report-management capability and paginates actual staff", async () => {
  const mod = saved(),
    token = issueSession(mod.id),
    target = saved(false);
  const result = db()
    .prepare(
      "INSERT INTO reports(reporter,user,message,text,reason,created,resolved) VALUES(?,?,1,'Evidence','Reviewed report',?,1)",
    )
    .run(mod.id, target.id, Date.now());
  expect(
    (await call(token, "reopen", undefined, Number(result.lastInsertRowid)))
      .status,
  ).toBe(200);
  expect(
    db()
      .prepare("SELECT resolved FROM reports WHERE id=?")
      .get(result.lastInsertRowid)!.resolved,
  ).toBe(0);
  const roster = permissionRoster(root(), {});
  expect(roster.moderators.length).toBeLessThanOrEqual(30);
  expect(roster.moderators.some((row) => row.id === mod.id)).toBe(true);
});
it("refuses to enable management from a source or unverified release without creating a database", async () => {
  const { mkdtemp, access, rmdir } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { spawnSync } = await import("node:child_process");
  const directory = await mkdtemp(join(tmpdir(), "carter-permission-gate-"));
  const file = join(directory, "isolated.sqlite");
  const result = spawnSync(
    "bun",
    ["infra/production/enable-moderator-permissions.ts", "0".repeat(40)],
    {
      cwd: process.cwd(),
      env: { ...process.env, PLAYER_CHAT_DB: file },
      encoding: "utf8",
    },
  );
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("current verified production release");
  await expect(access(file)).rejects.toThrow();
  await rmdir(directory);
});
