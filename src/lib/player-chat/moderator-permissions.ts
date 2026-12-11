import { db, isAdmin } from "./server";
import { authenticatedPlayer } from "./auth";
import {
  moderatorCapabilities,
  type ModeratorCapability,
} from "./moderator-permission-types";
export const moderatorPermissionSchema = `
CREATE TABLE IF NOT EXISTS community_moderator_grants(user TEXT NOT NULL,permission TEXT NOT NULL,allowed INTEGER NOT NULL CHECK(allowed IN (0,1)),actor TEXT NOT NULL,reason TEXT NOT NULL,updated INTEGER NOT NULL,PRIMARY KEY(user,permission));
CREATE TABLE IF NOT EXISTS community_moderation_meta(key TEXT PRIMARY KEY,value INTEGER NOT NULL);
INSERT OR IGNORE INTO community_moderation_meta(key,value) VALUES('permission-management-ready',0);
CREATE INDEX IF NOT EXISTS community_account_role ON player_accounts(role,user);
`;
export function moderatorPermissions(user: string): ModeratorCapability[] {
  if (
    !db()
      .prepare(
        "SELECT 1 FROM player_accounts WHERE user=? AND role='community_moderator'",
      )
      .get(user)
  )
    return [];
  const denied = new Set(
    db()
      .prepare(
        "SELECT permission FROM community_moderator_grants WHERE user=? AND allowed=0",
      )
      .all(user)
      .map((r) => String(r.permission)),
  );
  return moderatorCapabilities
    .map(([cap]) => cap)
    .filter((cap) => !denied.has(cap));
}
function administrator(request: Request) {
  if (!isAdmin(request))
    throw new Error("Permission management requires a full administrator.");
  return authenticatedPlayer(request)?.id ?? "key-administrator";
}
function audit(
  actor: string,
  action: string,
  target: string,
  reason: string,
  result: unknown,
) {
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(actor, action, target, reason, Date.now(), JSON.stringify(result));
}
function ready() {
  return (
    db()
      .prepare(
        "SELECT value FROM community_moderation_meta WHERE key='permission-management-ready'",
      )
      .get()?.value === 1
  );
}
export function permissionRoster(request: Request, value: unknown) {
  const actor = administrator(request),
    data =
      value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
  const query =
    typeof data.query === "string" ? data.query.slice(0, 60).trim() : "";
  const cursor = typeof data.before === "string" ? data.before : "";
  const prefix = query.replace(/[\\%_]/g, "\\$&") + "%";
  const rows = db()
    .prepare(
      `SELECT p.id,p.name,a.role FROM player_accounts a JOIN players p ON p.id=a.user WHERE a.role='community_moderator' ${query ? "AND (p.name LIKE ? ESCAPE '\\' COLLATE NOCASE OR p.id=?)" : ""} ${cursor ? "AND p.id<?" : ""} ORDER BY p.id DESC LIMIT 31`,
    )
    .all(...(query ? [prefix, query] : []), ...(cursor ? [cursor] : []));
  const more = rows.length > 30;
  if (more) rows.pop();
  audit(
    actor,
    "moderator-permission-roster",
    "staff",
    "Authorized capability review",
    { count: rows.length },
  );
  return {
    moderators: rows,
    next: more ? rows.at(-1)!.id : null,
    ready: ready(),
  };
}
export function permissionProfile(request: Request, id: unknown) {
  const actor = administrator(request);
  if (typeof id !== "string") throw new Error("Choose a moderator.");
  const user = db()
    .prepare(
      "SELECT p.id,p.name,a.role FROM player_accounts a JOIN players p ON p.id=a.user WHERE p.id=? AND a.role='community_moderator'",
    )
    .get(id);
  if (!user)
    throw new Error("Choose an existing saved community moderator account.");
  audit(
    actor,
    "moderator-permission-view",
    id,
    "Authorized capability review",
    {},
  );
  return {
    user,
    permissions: moderatorPermissions(id),
    overrides: db()
      .prepare(
        "SELECT permission,allowed,actor,reason,updated FROM community_moderator_grants WHERE user=?",
      )
      .all(id),
    ready: ready(),
  };
}
export function changeModeratorPermission(request: Request, value: unknown) {
  const actor = administrator(request);
  if (!ready())
    throw new Error(
      "Permission editing requires a verified capability-enforcing deployment.",
    );
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid capability request.");
  const data = value as Record<string, unknown>;
  if (
    typeof data.user !== "string" ||
    !db()
      .prepare(
        "SELECT 1 FROM player_accounts WHERE user=? AND role='community_moderator'",
      )
      .get(data.user)
  )
    throw new Error("Choose an existing saved community moderator account.");
  if (!moderatorCapabilities.some(([cap]) => cap === data.permission))
    throw new Error("Unknown moderator capability.");
  if (data.allowed !== true && data.allowed !== false && data.allowed !== null)
    throw new Error("Choose allowed, denied or role default.");
  if (
    typeof data.reason !== "string" ||
    data.reason.trim().length < 12 ||
    data.reason.length > 500
  )
    throw new Error("Provide a 12–500 character reason.");
  db().exec("BEGIN IMMEDIATE");
  try {
    const before =
      db()
        .prepare(
          "SELECT allowed FROM community_moderator_grants WHERE user=? AND permission=?",
        )
        .get(data.user, String(data.permission))?.allowed ?? null;
    if (data.allowed === null)
      db()
        .prepare(
          "DELETE FROM community_moderator_grants WHERE user=? AND permission=?",
        )
        .run(data.user, String(data.permission));
    else
      db()
        .prepare(
          "INSERT INTO community_moderator_grants(user,permission,allowed,actor,reason,updated) VALUES(?,?,?,?,?,?) ON CONFLICT(user,permission) DO UPDATE SET allowed=excluded.allowed,actor=excluded.actor,reason=excluded.reason,updated=excluded.updated",
        )
        .run(
          data.user,
          String(data.permission),
          Number(data.allowed),
          actor,
          data.reason.trim(),
          Date.now(),
        );
    audit(actor, "moderator-permission-change", data.user, data.reason.trim(), {
      permission: data.permission,
      previous: before,
      result: data.allowed,
    });
    db().exec("COMMIT");
  } catch (e) {
    db().exec("ROLLBACK");
    throw e;
  }
  return permissionProfile(request, data.user);
}
