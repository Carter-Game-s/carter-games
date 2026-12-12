import { db, isAdmin, isCommunityModerator, getUser } from "./server";
import { authenticatedPlayer } from "./auth";
import { moderatorPermissions } from "./moderator-permissions";
import { assertCommunityAction } from "./policy";
export type WarningActor = { id: string; kind: "administrator" | "moderator" };
function transaction<T>(work: () => T): T {
  db().exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db().exec("COMMIT");
    return result;
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
}
function audit(
  actor: WarningActor | undefined,
  target: string,
  action: string,
  id: number,
) {
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(
      actor?.id ?? "legacy-service",
      action,
      target,
      "Existing player warning updated",
      Date.now(),
      JSON.stringify({ warning: id }),
    );
}
// These low-level writes are called only by the existing authorized moderation
// service. Keep the existing current-warning projection for old clients.
export function recordWarning(
  target: string,
  reason: string,
  now: number,
  actor?: WarningActor,
) {
  transaction(() => {
    const result = db()
      .prepare(
        "INSERT INTO community_warning_history(target,actor,actor_kind,reason,created) VALUES(?,?,?,?,?)",
      )
      .run(target, actor?.id ?? null, actor?.kind ?? "unknown", reason, now);
    db()
      .prepare(
        "INSERT INTO player_warnings(user,text,created) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET text=excluded.text,created=excluded.created",
      )
      .run(target, reason, now);
    audit(actor, target, "warning-issued", Number(result.lastInsertRowid));
  });
}
export function recordWarningClear(
  target: string,
  now: number,
  actor?: WarningActor,
) {
  transaction(() => {
    const current = db()
      .prepare("SELECT text,created FROM player_warnings WHERE user=?")
      .get(target);
    if (!current) return;
    let row = db()
      .prepare(
        "SELECT id FROM community_warning_history WHERE target=? AND reason=? AND created=? AND cleared IS NULL ORDER BY id DESC LIMIT 1",
      )
      .get(target, current.text, current.created);
    if (!row) {
      const result = db()
        .prepare(
          "INSERT INTO community_warning_history(target,reason,created,imported) VALUES(?,?,?,1)",
        )
        .run(target, current.text, current.created);
      row = { id: result.lastInsertRowid };
    }
    db()
      .prepare(
        "UPDATE community_warning_history SET cleared=?,clear_actor=?,clear_kind=? WHERE id=? AND cleared IS NULL",
      )
      .run(now, actor?.id ?? null, actor?.kind ?? "unknown", row.id);
    db().prepare("DELETE FROM player_warnings WHERE user=?").run(target);
    audit(actor, target, "warning-cleared", Number(row.id));
  });
}
function page(target: string, input: unknown, administrative: boolean) {
  const value =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const before =
    value.before === undefined ? Number.MAX_SAFE_INTEGER : value.before;
  if (typeof before !== "number" || !Number.isSafeInteger(before) || before < 1)
    throw new Error("Invalid warning history cursor.");
  const rows = db()
    .prepare(
      `WITH current_warning AS (SELECT x.id FROM community_warning_history x JOIN player_warnings w ON w.user=x.target AND w.text=x.reason AND w.created=x.created WHERE x.target=? AND x.cleared IS NULL ORDER BY x.id DESC LIMIT 1)
    SELECT h.id,h.reason,h.created,h.cleared,h.imported,h.actor_kind AS issuer,h.clear_kind AS clearedBy,
    ${administrative ? "h.actor,h.clear_actor AS clearActor," : ""}
    CASE WHEN h.id=(SELECT id FROM current_warning) THEN 1 ELSE 0 END AS current
    FROM community_warning_history h WHERE h.target=? AND h.id<? ORDER BY h.id DESC LIMIT 51`,
    )
    .all(target, target, before);
  const more = rows.length > 50;
  if (more) rows.pop();
  return { warnings: rows, next: more ? rows.at(-1)!.id : null };
}
export function ownWarningHistory(request: Request, input: unknown) {
  const user = authenticatedPlayer(request);
  if (!user) throw new Error("Sign in to your current player session.");
  return page(user.id, input, false);
}
export function administrativeWarningHistory(
  request: Request,
  target: unknown,
  input: unknown,
) {
  const viewer = authenticatedPlayer(request),
    full = isAdmin(request);
  if (!full) {
    if (!viewer || viewer.ban > Date.now())
      throw new Error("Warning review permission required.");
    assertCommunityAction(viewer, "access");
    const permissions = viewer ? moderatorPermissions(viewer.id) : [];
    if (
      !permissions.includes("dashboard") ||
      !permissions.includes("users.warn")
    )
      throw new Error("Warning review permission required.");
    if (typeof target === "string" && isCommunityModerator(target))
      throw new Error(
        "A full administrator must review moderator warning history.",
      );
  }
  if (typeof target !== "string" || !getUser(target))
    throw new Error("Player not found.");
  const result = page(target, input, true);
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(
      viewer?.id ?? "key-administrator",
      "warning-history-view",
      target,
      "Authorized player warning review",
      Date.now(),
      JSON.stringify({ count: result.warnings.length }),
    );
  return result;
}
