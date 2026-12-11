import { recentNames, nameHistoryRetention } from "./name-history";
import { randomUUID } from "node:crypto";
import { db, isAdmin } from "./server";
import { authenticatedPlayer } from "./auth";
import {
  evidenceKinds,
  relationshipStatuses,
  type Relationship,
  type RelationshipAccount,
  type RelationshipGraph,
  type RelationshipDetail,
  type RelationshipStatus,
} from "./relationship-types";

let nextRetention = 0;
function expireEvidence() {
  const now = Date.now();
  if (now < nextRetention) return;
  const cutoff = now - 365 * 86_400_000;
  const changed = db()
    .prepare(
      "UPDATE community_relationships SET evidence='',notes='' WHERE updated<? AND (evidence<>'' OR notes<>'')",
    )
    .run(cutoff).changes;
  db()
    .prepare(
      "UPDATE community_relationship_reviews SET evidence='',reason='Evidence retention period expired' WHERE created<? AND evidence<>''",
    )
    .run(cutoff);
  if (changed)
    record(
      "retention-service",
      "relationship-evidence-expire",
      "relationships",
      "365-day evidence retention",
      { count: Number(changed) },
    );
  nextRetention = now + 86_400_000;
}
// A full administrator credential is required independently of the caller's UI or role label.
// Delegated community/room moderators do not receive relationship evidence.
function reviewer(request: Request) {
  if (!isAdmin(request))
    throw new Error("Relationship review requires a full administrator.");
  expireEvidence();
  return authenticatedPlayer(request)?.id ?? "key-administrator";
}
function record(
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
function input(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid relationship request.");
  return value as Record<string, unknown>;
}
function text(value: unknown, min: number, max: number, label: string) {
  if (
    typeof value !== "string" ||
    value.trim().length < min ||
    value.trim().length > max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
  )
    throw new Error(`${label} must contain ${min}–${max} characters.`);
  return value.trim();
}
function status(value: unknown) {
  if (!relationshipStatuses.includes(value as RelationshipStatus))
    throw new Error("Invalid relationship status.");
  return value as RelationshipStatus;
}
function existing(id: unknown) {
  if (typeof id !== "string") throw new Error("Choose a relationship.");
  const row = db()
    .prepare("SELECT * FROM community_relationships WHERE id=?")
    .get(id) as Relationship | undefined;
  if (!row) throw new Error("Relationship not found.");
  return row;
}
function accounts(ids: string[]): RelationshipAccount[] {
  if (!ids.length) return [];
  const now = Date.now();
  return db()
    .prepare(
      `SELECT p.id,p.name,
    EXISTS(SELECT 1 FROM player_accounts a WHERE a.user=p.id) AS registered,
    i.created,CAST(p.ban>? AS INTEGER) AS banned,
    (SELECT count(*) FROM community_case_entities e JOIN community_cases c ON c.id=e.case_id WHERE e.kind='account' AND e.target=p.id AND c.status NOT IN ('resolved','dismissed')) AS cases,
    CAST(p.ban>? AS INTEGER)+CAST(p.mute>? AS INTEGER)+
    (SELECT count(*) FROM community_restrictions r WHERE r.target=p.id AND r.revoked IS NULL AND (r.expires IS NULL OR r.expires>?)) AS sanctions,
    EXISTS(SELECT 1 FROM player_warnings w WHERE w.user=p.id) AS warning
    FROM players p LEFT JOIN community_identity i ON i.user=p.id
    WHERE p.id IN (${ids.map(() => "?").join(",")})`,
    )
    .all(now, now, now, now, ...ids) as Omit<
    RelationshipAccount,
    "previousNames"
  >[];
}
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

export function relationshipGraph(
  request: Request,
  value: unknown,
): RelationshipGraph {
  const actor = reviewer(request),
    data = input(value);
  const selectedStatus = data.status ? status(data.status) : "";
  const caseId = typeof data.caseId === "string" ? data.caseId : "";
  if (
    caseId &&
    !db().prepare("SELECT 1 FROM community_cases WHERE id=?").get(caseId)
  )
    throw new Error("Case not found.");
  const account =
    typeof data.account === "string" ? data.account.slice(0, 36) : "";
  const cursor =
    data.before === undefined ? Number.MAX_SAFE_INTEGER : Number(data.before);
  if (!Number.isSafeInteger(cursor) || cursor < 1)
    throw new Error("Invalid relationship cursor.");
  const edges = db()
    .prepare(
      `SELECT * FROM community_relationships WHERE seq<?
    ${caseId ? "AND EXISTS(SELECT 1 FROM community_case_entities ce WHERE ce.case_id=? AND ce.kind='relationship' AND ce.target=community_relationships.id)" : ""}
    ${selectedStatus ? "AND status=?" : ""} ${account ? "AND (first=? OR second=?)" : ""}
    ORDER BY seq DESC LIMIT 41`,
    )
    .all(
      cursor,
      ...(caseId ? [caseId] : []),
      ...(selectedStatus ? [selectedStatus] : []),
      ...(account ? [account, account] : []),
    ) as Relationship[];
  const more = edges.length > 40;
  if (more) edges.pop();
  const nodes = accounts([
    ...new Set(
      edges
        .flatMap((e) => [e.first, e.second])
        .concat(account ? [account] : []),
    ),
  ]);
  const counts = Object.fromEntries(
    relationshipStatuses.map((s) => [s, 0]),
  ) as RelationshipGraph["counts"];
  for (const row of db()
    .prepare(
      `SELECT status,count(*) AS total FROM community_relationships ${caseId ? "WHERE id IN (SELECT target FROM community_case_entities WHERE case_id=? AND kind='relationship')" : ""} GROUP BY status`,
    )
    .all(...(caseId ? [caseId] : [])))
    counts[row.status as RelationshipStatus] = Number(row.total);
  record(
    actor,
    "relationships-view",
    account || "graph",
    "Restricted evidence workspace accessed",
    { status: selectedStatus, count: edges.length, before: cursor },
  );
  return {
    edges,
    nodes,
    next: more ? edges.at(-1)!.seq : null,
    counts,
    asOf: Date.now(),
  };
}
export function relationshipSearch(request: Request, value: unknown) {
  const actor = reviewer(request),
    data = input(value);
  const query = text(data.query, 2, 60, "Account search");
  // Prefix matching uses indexed names/IDs; no all-account export or private identifiers.
  const prefix = query.replace(/[\\%_]/g, "\\$&") + "%";
  const rows = db()
    .prepare(
      `SELECT id FROM players WHERE name LIKE ? ESCAPE '\\' COLLATE NOCASE
    UNION SELECT id FROM players WHERE id LIKE ? ESCAPE '\\'
    UNION SELECT user AS id FROM community_name_history WHERE name LIKE ? ESCAPE '\\' COLLATE NOCASE AND changed>? LIMIT 20`,
    )
    .all(prefix, prefix, prefix, Date.now() - nameHistoryRetention);
  record(
    actor,
    "relationships-search",
    "accounts",
    "Restricted account search",
    { count: rows.length },
  );
  const selected = accounts(rows.map((r) => String(r.id)));
  const names = recentNames(selected.map((r) => r.id));
  return selected.map((account) => ({
    ...account,
    previousNames: names
      .filter((n) => n.user === account.id)
      .map((n) => ({ name: n.name, changed: n.changed })),
  }));
}
export function relationshipAccount(request: Request, id: unknown) {
  const actor = reviewer(request);
  const user = text(id, 36, 36, "Account ID");
  const account = accounts([user])[0];
  if (!account) throw new Error("Account not found.");
  record(
    actor,
    "relationship-profile-view",
    user,
    "Authorized display-name history review",
    {},
  );
  return {
    ...account,
    previousNames: recentNames([user]).map((n) => ({
      name: n.name,
      changed: n.changed,
    })),
  };
}
export function relationshipDetail(
  request: Request,
  id: unknown,
): RelationshipDetail {
  const actor = reviewer(request),
    relationship = existing(id);
  record(
    actor,
    "relationship-evidence-view",
    relationship.id,
    "Restricted evidence reviewed",
    {},
  );
  return {
    relationship,
    cases: db()
      .prepare(
        "SELECT c.id,c.title,c.status FROM community_case_entities e JOIN community_cases c ON c.id=e.case_id WHERE e.kind='relationship' AND e.target=? ORDER BY c.updated DESC LIMIT 20",
      )
      .all(relationship.id) as { id: string; title: string; status: string }[],
    history: db()
      .prepare(
        "SELECT id,actor,status,reason,evidence,created FROM community_relationship_reviews WHERE relationship=? ORDER BY id DESC LIMIT 50",
      )
      .all(relationship.id) as RelationshipDetail["history"],
  };
}
export function createRelationship(request: Request, value: unknown) {
  const actor = reviewer(request),
    data = input(value);
  const pair = [
    text(data.first, 36, 36, "First account ID"),
    text(data.second, 36, 36, "Second account ID"),
  ].sort();
  if (pair[0] === pair[1] || accounts(pair).length !== 2)
    throw new Error("Choose two different existing accounts.");
  if (
    !evidenceKinds.includes(
      data.classification as (typeof evidenceKinds)[number],
    )
  )
    throw new Error("Choose a first-party evidence classification.");
  const evidence = text(data.evidence, 20, 1500, "Evidence"),
    notes = text(data.notes ?? "", 0, 1500, "Notes");
  if (data.acknowledge !== true)
    throw new Error("Acknowledge the evidence and privacy requirements.");
  const id = randomUUID(),
    now = Date.now();
  transaction(() => {
    if (
      db()
        .prepare(
          "SELECT 1 FROM community_relationships WHERE first=? AND second=?",
        )
        .get(...pair)
    )
      throw new Error(
        "This pair already has a relationship. Review the existing record.",
      );
    db()
      .prepare(
        `INSERT INTO community_relationships(id,first,second,status,classification,confidence,evidence,notes,actor,created,updated)
      VALUES(?,?,?,'pending',?,'low',?,?,?,?,?)`,
      )
      .run(
        id,
        ...pair,
        String(data.classification),
        evidence,
        notes,
        actor,
        now,
        now,
      );
    db()
      .prepare(
        "INSERT INTO community_relationship_reviews(relationship,actor,status,reason,evidence,created) VALUES(?,?,'pending',?,?,?)",
      )
      .run(id, actor, "Submitted for human review", evidence, now);
    record(
      actor,
      "relationship-create",
      id,
      "Documented evidence submitted for human review",
      { first: pair[0], second: pair[1], status: "pending" },
    );
  });
  return relationshipDetail(request, id);
}
export function reviewRelationship(request: Request, value: unknown) {
  const actor = reviewer(request),
    data = input(value),
    nextStatus = status(data.status);
  const reason = text(data.reason, 12, 1000, "Review reason"),
    evidence = text(data.evidence, 20, 1500, "Evidence"),
    notes = text(data.notes ?? "", 0, 1500, "Notes");
  if (!["low", "medium", "high"].includes(String(data.confidence)))
    throw new Error("Choose confidence.");
  if (data.acknowledge !== true)
    throw new Error(
      "Acknowledge human review. Shared networks are not proof of identity.",
    );
  if (nextStatus === "confirmed" && data.confidence !== "high")
    throw new Error("Confirmation requires high-confidence reviewed evidence.");
  transaction(() => {
    const old = existing(data.id);
    if (data.version !== old.version)
      throw new Error("This record changed. Reload before reviewing.");
    const now = Date.now();
    db()
      .prepare(
        "UPDATE community_relationships SET status=?,confidence=?,evidence=?,notes=?,reviewer=?,updated=?,version=version+1 WHERE id=? AND version=?",
      )
      .run(
        nextStatus,
        String(data.confidence),
        evidence,
        notes,
        actor,
        now,
        old.id,
        old.version,
      );
    db()
      .prepare(
        "INSERT INTO community_relationship_reviews(relationship,actor,status,reason,evidence,created) VALUES(?,?,?,?,?,?)",
      )
      .run(old.id, actor, nextStatus, reason, evidence, now);
    record(actor, "relationship-review", old.id, reason, {
      previous: { status: old.status, version: old.version },
      result: { status: nextStatus, version: old.version + 1 },
    });
  });
  // This workflow never changes sanctions, memberships or authentication.
  return relationshipDetail(request, data.id);
}
