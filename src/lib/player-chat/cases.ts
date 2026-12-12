import { randomUUID } from "node:crypto";
import { db, isAdmin } from "./server";
import { authenticatedPlayer } from "./auth";
import {
  caseStatuses,
  caseEntityKinds,
  type CaseStatus,
  type CaseEntityKind,
  type ModerationCase,
  type CaseDetail,
  type CaseHistoryItem,
} from "./case-types";
function admin(request: Request) {
  if (!isAdmin(request))
    throw new Error("Case management requires a full administrator.");
  return authenticatedPlayer(request)?.id ?? "key-administrator";
}
function object(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid case request.");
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
function existing(id: unknown) {
  if (typeof id !== "string") throw new Error("Choose a case.");
  const row = db()
    .prepare("SELECT * FROM community_cases WHERE id=?")
    .get(id) as ModerationCase | undefined;
  if (!row) throw new Error("Case not found.");
  return row;
}
function audit(
  actor: string,
  action: string,
  target: string,
  reason: string,
  result: unknown = {},
) {
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(actor, action, target, reason, Date.now(), JSON.stringify(result));
}
function timeline(
  actor: string,
  id: string,
  action: string,
  reason: string,
  result: unknown,
) {
  const event = db()
    .prepare(
      "INSERT INTO community_case_timeline(case_id,actor,action,reason,result,created) VALUES(?,?,?,?,?,?)",
    )
    .run(id, actor, action, reason, JSON.stringify(result), Date.now());
  db()
    .prepare("UPDATE community_cases SET updated=max(updated,?) WHERE id=?")
    .run(Date.now(), id);
  // Detailed case state stays in the restricted timeline rather than being copied into general logs.
  audit(actor, action, id, reason, {
    caseEvent: Number(event.lastInsertRowid),
  });
}
function transaction<T>(work: () => T): T {
  db().exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db().exec("COMMIT");
    return result;
  } catch (e) {
    db().exec("ROLLBACK");
    throw e;
  }
}
function assignment(value: unknown) {
  if (value === null || value === "" || value === undefined) return null;
  if (value === "key-administrator") return value;
  if (
    typeof value !== "string" ||
    !db()
      .prepare("SELECT 1 FROM player_accounts WHERE user=? AND role<>'player'")
      .get(value)
  )
    throw new Error(
      "Assign an existing moderator account or the platform administrator.",
    );
  return value;
}
function priority(value: unknown) {
  if (!["normal", "high", "urgent"].includes(String(value)))
    throw new Error("Choose a case priority.");
  return String(value);
}
function snapshot(kind: CaseEntityKind, target: string) {
  // Only bounded, relevant first-party evidence is copied. Never SELECT account/session credential columns.
  const queries: Record<CaseEntityKind, string> = {
    account: "SELECT id,name,mute,ban FROM players WHERE id=?",
    room: "SELECT r.id,r.name,s.visibility,s.description FROM player_chat_rooms r JOIN community_room_settings s ON s.room=r.id WHERE r.id=?",
    "main-message": "SELECT id,user,name,text,created FROM messages WHERE id=?",
    "room-message":
      "SELECT id,room,user,name,text,created FROM player_chat_room_messages WHERE id=?",
    "main-report":
      "SELECT id,user,message,text,reason,created,resolved FROM reports WHERE id=?",
    "room-report":
      "SELECT id,room,message,target,text,reason,created,status FROM community_room_reports WHERE id=?",
    relationship:
      "SELECT id,first,second,status,classification,confidence FROM community_relationships WHERE id=?",
    sanction:
      "SELECT id,kind,scope,rooms,target,reason,actor,created,expires,revoked FROM community_restrictions WHERE id=?",
    warning: "SELECT user,text,created FROM player_warnings WHERE user=?",
  };
  const row = db().prepare(queries[kind]).get(target);
  if (!row) throw new Error("Related record not found.");
  return JSON.stringify(row);
}
function addEntity(actor: string, id: string, value: unknown) {
  const data = object(value);
  if (!caseEntityKinds.includes(data.kind as CaseEntityKind))
    throw new Error("Choose a supported related record type.");
  const kind = data.kind as CaseEntityKind,
    target = text(data.target, 1, 80, "Related record ID");
  if (
    Number(
      db()
        .prepare(
          "SELECT count(*) AS n FROM community_case_entities WHERE case_id=?",
        )
        .get(id)!.n,
    ) >= 100
  )
    throw new Error("A case can include up to 100 related records.");
  const evidence = snapshot(kind, target);
  const result = db()
    .prepare(
      "INSERT OR IGNORE INTO community_case_entities(case_id,kind,target,snapshot,actor,created) VALUES(?,?,?,?,?,?)",
    )
    .run(id, kind, target, evidence, actor, Date.now());
  if (result.changes && kind === "relationship") {
    const relationship = JSON.parse(evidence) as {
      first: string;
      second: string;
    };
    addEntity(actor, id, { kind: "account", target: relationship.first });
    addEntity(actor, id, { kind: "account", target: relationship.second });
  }
  if (result.changes)
    timeline(
      actor,
      id,
      "case-record-link",
      "Related first-party record associated",
      { kind, target },
    );
}
export function listCases(request: Request, value: unknown) {
  const actor = admin(request),
    data = object(value);
  const before =
    data.before === undefined ? Number.MAX_SAFE_INTEGER : Number(data.before);
  if (!Number.isSafeInteger(before) || before < 1)
    throw new Error("Invalid case cursor.");
  const status = data.status ? String(data.status) : "";
  if (status && !caseStatuses.includes(status as CaseStatus))
    throw new Error("Invalid case status.");
  const query =
    typeof data.query === "string" ? data.query.slice(0, 100).trim() : "";
  const prefix = query.replace(/[\\%_]/g, "\\$&") + "%";
  const rows = db()
    .prepare(
      `SELECT * FROM community_cases WHERE seq<? ${status ? "AND status=?" : ""} ${query ? "AND (title LIKE ? ESCAPE '\\' COLLATE NOCASE OR id=?)" : ""} ORDER BY seq DESC LIMIT 21`,
    )
    .all(
      before,
      ...(status ? [status] : []),
      ...(query ? [prefix, query] : []),
    ) as ModerationCase[];
  const more = rows.length > 20;
  if (more) rows.pop();
  audit(
    actor,
    "case-list-view",
    "cases",
    "Authorized investigation workspace accessed",
    { count: rows.length },
  );
  return { cases: rows, next: more ? rows.at(-1)!.seq : null };
}
function historyPage(id: string, kind: "notes" | "timeline", before: number) {
  const rows = db()
    .prepare(
      kind === "notes"
        ? "SELECT id,actor,text,created FROM community_case_notes WHERE case_id=? AND id<? ORDER BY id DESC LIMIT 51"
        : "SELECT id,actor,action,reason,result,created FROM community_case_timeline WHERE case_id=? AND id<? ORDER BY id DESC LIMIT 51",
    )
    .all(id, before) as CaseHistoryItem[];
  const more = rows.length > 50;
  if (more) rows.pop();
  return { items: rows, next: more ? rows.at(-1)!.id : null };
}
export function caseHistory(request: Request, value: unknown) {
  const actor = admin(request),
    data = object(value),
    record = existing(data.id);
  if (data.kind !== "notes" && data.kind !== "timeline")
    throw new Error("Choose notes or timeline history.");
  const before =
    data.before === undefined ? Number.MAX_SAFE_INTEGER : data.before;
  if (typeof before !== "number" || !Number.isSafeInteger(before) || before < 1)
    throw new Error("Invalid case history cursor.");
  const page = historyPage(record.id, data.kind, before);
  audit(
    actor,
    "case-history-view",
    record.id,
    "Authorized investigation history accessed",
    { kind: data.kind, before, count: page.items.length },
  );
  return page;
}
export function caseDetail(request: Request, id: unknown): CaseDetail {
  const actor = admin(request),
    record = existing(id);
  audit(
    actor,
    "case-evidence-view",
    record.id,
    "Authorized investigation evidence accessed",
  );
  const notes = historyPage(record.id, "notes", Number.MAX_SAFE_INTEGER),
    timeline = historyPage(record.id, "timeline", Number.MAX_SAFE_INTEGER);
  return {
    record,
    nextNotes: notes.next,
    nextTimeline: timeline.next,
    entities: db()
      .prepare(
        "SELECT * FROM community_case_entities WHERE case_id=? ORDER BY id LIMIT 100",
      )
      .all(record.id) as CaseDetail["entities"],
    notes: notes.items as CaseDetail["notes"],
    timeline: timeline.items as CaseDetail["timeline"],
  };
}
export function createCase(request: Request, value: unknown) {
  const actor = admin(request),
    data = object(value),
    title = text(data.title, 5, 100, "Case title"),
    description = text(data.description, 10, 2000, "Description"),
    assigned = assignment(data.assignee),
    level = priority(data.priority ?? "normal"),
    id = randomUUID(),
    now = Date.now();
  transaction(() => {
    db()
      .prepare(
        "INSERT INTO community_cases(id,title,description,status,priority,assignee,actor,created,updated) VALUES(?,?,?,'open',?,?,?,?,?)",
      )
      .run(id, title, description, level, assigned, actor, now, now);
    timeline(actor, id, "case-create", "Investigation opened", {
      title,
      status: "open",
      priority: level,
      assignee: assigned,
    });
    if (Array.isArray(data.entities)) {
      if (data.entities.length > 20)
        throw new Error("Link at most 20 records when creating a case.");
      for (const entity of data.entities) addEntity(actor, id, entity);
    }
  });
  return caseDetail(request, id);
}
export function updateCase(request: Request, value: unknown) {
  const actor = admin(request),
    data = object(value),
    reason = text(data.reason, 12, 1000, "Change reason"),
    title = text(data.title, 5, 100, "Case title"),
    description = text(data.description, 10, 2000, "Description"),
    assigned = assignment(data.assignee),
    level = priority(data.priority),
    status = String(data.status);
  if (!caseStatuses.includes(status as CaseStatus))
    throw new Error("Invalid case status.");
  const resolution = text(
    data.resolution ?? "",
    ["resolved", "dismissed"].includes(status) ? 12 : 0,
    1500,
    "Resolution",
  );
  transaction(() => {
    const old = existing(data.id);
    if (data.version !== old.version)
      throw new Error("Case changed. Reload before editing.");
    db()
      .prepare(
        "UPDATE community_cases SET title=?,description=?,status=?,priority=?,assignee=?,resolution=?,updated=?,version=version+1 WHERE id=? AND version=?",
      )
      .run(
        title,
        description,
        status,
        level,
        assigned,
        resolution,
        Date.now(),
        old.id,
        old.version,
      );
    timeline(actor, old.id, "case-update", reason, {
      previous: {
        title: old.title,
        description: old.description,
        resolution: old.resolution,
        status: old.status,
        priority: old.priority,
        assignee: old.assignee,
        version: old.version,
      },
      result: {
        title,
        description,
        status,
        priority: level,
        assignee: assigned,
        resolution,
        version: old.version + 1,
      },
    });
  });
  return caseDetail(request, data.id);
}
export function noteCase(request: Request, value: unknown) {
  const actor = admin(request),
    data = object(value),
    record = existing(data.id),
    note = text(data.text, 3, 2000, "Internal note");
  transaction(() => {
    db()
      .prepare(
        "INSERT INTO community_case_notes(case_id,actor,text,created) VALUES(?,?,?,?)",
      )
      .run(record.id, actor, note, Date.now());
    timeline(actor, record.id, "case-note", "Internal note appended", {});
  });
  return caseDetail(request, record.id);
}
export function linkCase(request: Request, value: unknown) {
  const actor = admin(request),
    data = object(value),
    record = existing(data.id);
  transaction(() => addEntity(actor, record.id, data));
  return caseDetail(request, record.id);
}
