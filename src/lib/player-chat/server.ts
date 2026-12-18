import { warningHistorySchema } from "./warning-schema";
import {
  recordWarning,
  recordWarningClear,
  type WarningActor,
} from "./warning-history";
import {
  moderatorPermissionSchema,
  moderatorPermissions,
} from "./moderator-permissions";
import {
  nameHistorySchema,
  rememberName,
  nameHistoryRetention,
} from "./name-history";
import { moderationCaseSchema } from "./case-schema";
import { relationshipSchema } from "./relationship-schema";
import { assertRoomAccess } from "./rooms";
import { communityRoomSchema } from "./room-schema";
import { communityMessage, enforceMessageBudget } from "./message-policy";
import { authenticatedPlayer, sessionToken } from "./auth";
import {
  assertCommunityAction,
  blockedCommunityRecipients,
  communityState,
  communityOverview,
} from "./policy";
import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  siteFeatures,
  type PlayerMessage,
  type RoomControls,
  type SiteStatus,
  type SiteFeature,
} from "./rules";

type User = {
  id: string;
  name: string;
  mute: number;
  ban: number;
  isRegistered?: boolean;
};
type Listener = {
  id: string;
  session: string;
  room: string;
  subscriptionAware: boolean;
  batchAware: boolean;
  user: string;
  send: (event: string, value: unknown) => void;
  close: () => void;
};
const listeners = new Set<Listener>();
let shuttingDown = false;
let shutdownHandlersRegistered = false;
function drainConnections() {
  shuttingDown = true;
  for (const listener of [...listeners]) listener.close();
}
const day = 86_400_000;
const permanent = 8_640_000_000_000_000;
let database: DatabaseSync | undefined;
let nextCleanup = 0;

export function db() {
  if (database) return database;
  if (!process.env.PLAYER_CHAT_DB)
    throw new Error("Player chat is unavailable.");
  database = new DatabaseSync(process.env.PLAYER_CHAT_DB);
  try {
    database.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=2000;
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE NOT NULL,
      seen INTEGER NOT NULL, mute INTEGER NOT NULL DEFAULT 0, ban INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS player_accounts(
      user TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'player',
      moderator_name TEXT
    );
    CREATE TABLE IF NOT EXISTS community_restrictions(
      id TEXT PRIMARY KEY,kind TEXT NOT NULL,scope TEXT NOT NULL,rooms TEXT NOT NULL DEFAULT '[]',
      target TEXT,reason TEXT NOT NULL,actor TEXT NOT NULL,created INTEGER NOT NULL,expires INTEGER,
      revoked INTEGER,revoker TEXT,revocation_reason TEXT,seconds INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS community_active_restrictions ON community_restrictions(target,expires) WHERE revoked IS NULL;
    CREATE TABLE IF NOT EXISTS community_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,
      action TEXT NOT NULL,target TEXT NOT NULL,reason TEXT NOT NULL,created INTEGER NOT NULL,result TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS player_chat_rooms(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE COLLATE NOCASE,owner TEXT NOT NULL,created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS player_chat_room_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,room TEXT NOT NULL,user TEXT NOT NULL,
      nonce TEXT NOT NULL,name TEXT NOT NULL,text TEXT NOT NULL,created INTEGER NOT NULL,UNIQUE(user,nonce));
    CREATE INDEX IF NOT EXISTS player_chat_room_history ON player_chat_room_messages(room,id DESC);
    CREATE INDEX IF NOT EXISTS player_chat_room_user ON player_chat_room_messages(user,id DESC);
    CREATE TABLE IF NOT EXISTS community_sessions(
      token_hash TEXT PRIMARY KEY, user TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS community_sessions_user ON community_sessions(user);
    CREATE INDEX IF NOT EXISTS community_sessions_expiry ON community_sessions(expires);
    CREATE TABLE IF NOT EXISTS community_legacy_sessions(user TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL,
      nonce TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL,
      announcement INTEGER NOT NULL DEFAULT 0, UNIQUE(user, nonce));
    CREATE INDEX IF NOT EXISTS messages_user ON messages(user,id DESC);
    CREATE INDEX IF NOT EXISTS messages_user_created ON messages(user,created);
    CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY AUTOINCREMENT, reporter TEXT NOT NULL, user TEXT NOT NULL,
      message INTEGER NOT NULL, text TEXT NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0, UNIQUE(reporter,message));
    CREATE INDEX IF NOT EXISTS reports_user ON reports(user,id DESC);
    CREATE TABLE IF NOT EXISTS hidden_messages(id INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS room_controls(singleton INTEGER PRIMARY KEY CHECK(singleton=1),
      locked INTEGER NOT NULL DEFAULT 0, slow INTEGER NOT NULL DEFAULT 0, pinned INTEGER);
    INSERT OR IGNORE INTO room_controls(singleton) VALUES(1);
    CREATE TABLE IF NOT EXISTS player_warnings(user TEXT PRIMARY KEY, text TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS player_notes(id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL,
      text TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS player_labels(user TEXT PRIMARY KEY, label TEXT NOT NULL,
      updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS entertainment_preferences (
      user TEXT PRIMARY KEY, watchlist TEXT NOT NULL DEFAULT '[]', history TEXT NOT NULL DEFAULT '[]',
      watched_episodes TEXT NOT NULL DEFAULT '[]', progress TEXT NOT NULL DEFAULT '{}', updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS entertainment_admin_config (
      key TEXT PRIMARY KEY, value TEXT NOT NULL, actor TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS entertainment_imports (
      media_type TEXT NOT NULL CHECK(media_type IN ('movie','tv')),
      tmdb_id INTEGER NOT NULL CHECK(tmdb_id > 0), title TEXT NOT NULL,
      overview TEXT NOT NULL DEFAULT '', release_date TEXT NOT NULL DEFAULT '',
      poster_path TEXT, backdrop_path TEXT, rating REAL,
      genre_ids TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending','approved','rejected')),
      added_at INTEGER NOT NULL, reviewed_at INTEGER, reviewer TEXT,
      PRIMARY KEY(media_type, tmdb_id));
    CREATE INDEX IF NOT EXISTS entertainment_imports_status
      ON entertainment_imports(status, added_at DESC);
    CREATE INDEX IF NOT EXISTS player_labels_lookup ON player_labels(label COLLATE NOCASE,user);
    CREATE INDEX IF NOT EXISTS players_recent_lookup ON players(seen DESC,id DESC);
    CREATE TABLE IF NOT EXISTS site_policy(key TEXT PRIMARY KEY, text TEXT NOT NULL DEFAULT '',
      tone TEXT NOT NULL DEFAULT 'info', until INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS report_priority(id INTEGER PRIMARY KEY, level INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS moderation(id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL, target TEXT NOT NULL, created INTEGER NOT NULL);
    ${communityRoomSchema}
    ${relationshipSchema}
    ${moderationCaseSchema}
    ${nameHistorySchema}
    ${moderatorPermissionSchema}
    ${warningHistorySchema}
    COMMIT;
  `);
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {}
    database.close();
    database = undefined;
    throw error;
  }
  return database;
}

function ensurePlayerRooms() {
  db();
}

export function getUser(id: string) {
  return db()
    .prepare(
      "SELECT players.id,players.name,players.mute,players.ban,EXISTS(SELECT 1 FROM player_accounts WHERE player_accounts.user=players.id) AS isRegistered FROM players WHERE players.id=?",
    )
    .get(id) as User | undefined;
}

function anonymousName(exclude = "") {
  const query = db().prepare(
    "SELECT 1 FROM players WHERE name=? COLLATE NOCASE UNION ALL SELECT 1 FROM player_accounts WHERE username=? COLLATE NOCASE LIMIT 1",
  );
  for (let i = 0; i < 35; i++) {
    const candidate = "Anonymous" + randomInt(1000, i < 20 ? 10000 : 10000000);
    if (candidate !== exclude && !query.get(candidate, candidate))
      return candidate;
  }
  throw new Error("Could not assign a name. Try again.");
}

export function session(id: string) {
  const now = Date.now();
  if (now >= nextCleanup) {
    nextCleanup = now + day;
    db()
      .prepare("DELETE FROM community_name_history WHERE changed<?")
      .run(now - nameHistoryRetention);
    db()
      .prepare(
        `DELETE FROM players WHERE seen<? AND mute<? AND ban<?
      AND id NOT IN (SELECT user FROM reports WHERE resolved=0)
      AND id NOT IN (SELECT user FROM player_accounts)
      AND id NOT IN (SELECT target FROM community_warning_history)
      AND id NOT IN (SELECT owner FROM player_chat_rooms)
      AND id NOT IN (SELECT user FROM community_room_members)
      AND id NOT IN (SELECT first FROM community_relationships)
      AND id NOT IN (SELECT second FROM community_relationships)
      AND id NOT IN (SELECT target FROM community_case_entities WHERE kind='account')`,
      )
      .run(now - day * 180, now, now);
  }
  const user = getUser(id);
  if (user) {
    db().prepare("UPDATE players SET seen=? WHERE id=?").run(now, id);
    return user;
  }
  if (
    Number(
      db().prepare("SELECT COUNT(*) AS count FROM players").get()?.count,
    ) >= 30000
  )
    throw new Error("Chat is at capacity. Try again later.");
  const created = {
    id: randomUUID(),
    name: anonymousName(),
    mute: 0,
    ban: 0,
    isRegistered: false,
  };
  db()
    .prepare("INSERT INTO players(id,name,seen) VALUES(?,?,?)")
    .run(created.id, created.name, now);
  db()
    .prepare(
      "INSERT OR IGNORE INTO community_identity(user,created) VALUES(?,?)",
    )
    .run(created.id, now);
  return created;
}

const accountName = /^[a-z][a-z0-9_-]{2,19}$/i;
function validateAccountCredentials(username: unknown, password: unknown) {
  if (typeof username !== "string" || !accountName.test(username))
    throw new Error(
      "Username must be 3–20 characters, start with a letter, and use only letters, numbers, _ or -.",
    );
  if (
    /^anonymous/i.test(username) ||
    unsafeName.test(username.replace(/[_-]/g, ""))
  )
    throw new Error("That username is reserved.");
  if (
    typeof password !== "string" ||
    password.length < 10 ||
    password.length > 128
  )
    throw new Error("Password must be between 10 and 128 characters.");
}

export function registerAccount(
  userId: string,
  username: unknown,
  password: unknown,
) {
  validateAccountCredentials(username, password);
  const user = getUser(userId);
  if (!user) throw new Error("Guest session expired. Reconnect and try again.");
  if (db().prepare("SELECT 1 FROM player_accounts WHERE user=?").get(userId))
    throw new Error("This session already has an account.");
  const name = username as string;
  if (
    db()
      .prepare("SELECT 1 FROM players WHERE name=? COLLATE NOCASE AND id<>?")
      .get(name, userId)
  )
    throw new Error("That username is already in use.");
  const salt = randomBytes(16);
  const passwordHash = scryptSync(password as string, salt, 64);
  const now = Date.now();
  db().exec("BEGIN IMMEDIATE");
  try {
    if (
      db()
        .prepare(
          "SELECT 1 FROM player_accounts WHERE username=? COLLATE NOCASE",
        )
        .get(name)
    )
      throw new Error("That username is already in use.");
    db()
      .prepare(
        "INSERT INTO player_accounts(user,username,salt,password_hash) VALUES(?,?,?,?)",
      )
      .run(userId, name, salt.toString("hex"), passwordHash.toString("hex"));
    if (user.name !== name) rememberName(userId, user.name, now);
    db()
      .prepare("UPDATE players SET name=?,seen=? WHERE id=?")
      .run(name, now, userId);
    db().exec("COMMIT");
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
  for (const listener of listeners)
    if (listener.user === userId) {
      listener.send("name", name);
      listener.send("account", { registered: true, loginName: name });
    }
  if (user.name !== name) broadcast("renamed", { from: user.name, to: name });
  return getUser(userId)!;
}

export function savedLoginName(user: string) {
  return (
    (db().prepare("SELECT username FROM player_accounts WHERE user=?").get(user)
      ?.username as string | undefined) ?? null
  );
}

export function loginAccount(username: unknown, password: unknown) {
  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    username.length > 20 ||
    password.length > 128
  )
    throw new Error("Invalid username or password.");
  const account = db()
    .prepare(
      "SELECT user,salt,password_hash FROM player_accounts WHERE username=? COLLATE NOCASE",
    )
    .get(username) as
    { user: string; salt: string; password_hash: string } | undefined;
  if (!account) throw new Error("Invalid username or password.");
  const supplied = scryptSync(password, Buffer.from(account.salt, "hex"), 64);
  const expected = Buffer.from(account.password_hash, "hex");
  if (
    expected.length !== supplied.length ||
    !timingSafeEqual(expected, supplied)
  )
    throw new Error("Invalid username or password.");
  db()
    .prepare("UPDATE players SET seen=? WHERE id=?")
    .run(Date.now(), account.user);
  return getUser(account.user)!;
}

export const connectedPlayerIds = () =>
  new Set([...listeners].map((item) => item.user));
export const connected = () =>
  new Set([...listeners].map((item) => item.user)).size;
export function selectRoomConnection(
  user: User,
  request: Request,
  connection: string | null,
  room: string,
) {
  if (!connection) return;
  if (room) assertRoomAccess(user, room);
  else assertCommunityAction(user, "access", "");
  const listener = [...listeners].find(
    (item) =>
      item.id === connection &&
      item.user === user.id &&
      item.session === sessionToken(request),
  );
  if (listener) {
    listener.room = room;
    listener.subscriptionAware = true;
  }
}
export function broadcast(event: string, data: unknown) {
  if (event === "room-access-changed") {
    const update = data as { room: string; user: string };
    for (const listener of listeners)
      if (listener.user === update.user) {
        if (listener.room === update.room) listener.room = "";
        listener.send(event, data);
      }
    return;
  }
  const roomEvent = [
    "room-message",
    "room-message-deleted",
    "room-messages-deleted",
    "room-deleted",
    "room-cleared",
    "room-updated",
    "room-presence",
  ].includes(event);
  const room = roomEvent
    ? typeof data === "string"
      ? data
      : String((data as { room: string }).room)
    : "";
  const settings = roomEvent
    ? db()
        .prepare(
          "SELECT visibility,deleted FROM community_room_settings WHERE room=?",
        )
        .get(room)
    : null;
  let audience = [...listeners].filter(
    (listener) =>
      !roomEvent ||
      listener.room === room ||
      (!listener.subscriptionAware && settings?.visibility === "public"),
  );
  if (roomEvent) {
    if (!settings || (settings.deleted && event !== "room-deleted")) return;
    if (settings.visibility !== "public") {
      const members = new Set(
        db()
          .prepare("SELECT user FROM community_room_members WHERE room=?")
          .all(room)
          .map((row) => row.user),
      );
      audience = audience.filter((listener) => members.has(listener.user));
    }
  }
  const content = roomEvent || event === "message" || event === "restored";
  const blocked = content
    ? blockedCommunityRecipients(
        audience.map((listener) => listener.user),
        room,
      )
    : null;
  for (const listener of audience)
    if (!blocked?.has(listener.user)) listener.send(event, data);
  if (event === "room-message") {
    const members = new Set(
      db()
        .prepare(
          "SELECT user FROM community_room_members WHERE room=? AND notify=1",
        )
        .all(room)
        .map((row) => row.user),
    );
    const others = [...listeners].filter(
      (listener) => listener.room !== room && members.has(listener.user),
    );
    const denied = blockedCommunityRecipients(
      others.map((listener) => listener.user),
      room,
    );
    for (const listener of others)
      if (!denied.has(listener.user)) listener.send("room-activity", { room });
  }
}

export function disconnectPlayer(id: string) {
  for (const listener of [...listeners])
    if (listener.user === id) listener.close();
}

export function broadcastCommunityPolicy(user?: string) {
  for (const listener of [...listeners]) {
    if (user && listener.user !== user) continue;
    const state = communityState(listener.user);
    listener.send("community-policy", state);
    if (
      state.restrictions.some((r) => r.kind === "ban" && r.scope === "platform")
    ) {
      listener.send("banned", true);
      listener.close();
    }
  }
}

function roomControls(): RoomControls {
  const config = db()
    .prepare("SELECT locked,slow,pinned FROM room_controls WHERE singleton=1")
    .get()!;
  return {
    locked: Boolean(config.locked),
    slow: Number(config.slow),
    pinned:
      config.pinned === null
        ? null
        : ((db()
            .prepare(
              "SELECT id,name,text,created,announcement FROM messages WHERE id=? AND id NOT IN (SELECT id FROM hidden_messages)",
            )
            .get(config.pinned) as PlayerMessage | undefined) ?? null),
  };
}

export function history(before = Number.MAX_SAFE_INTEGER, limit = 35) {
  return (
    db()
      .prepare(
        "SELECT id,name,text,created,announcement FROM messages WHERE id<? AND id NOT IN (SELECT id FROM hidden_messages) ORDER BY id DESC LIMIT ?",
      )
      .all(before, limit) as PlayerMessage[]
  ).reverse();
}

export function subscribe(user: User, request: Request) {
  if (shuttingDown)
    return new Response("Chat is restarting. Reconnect shortly.", {
      status: 503,
      headers: { "Retry-After": "2" },
    });
  if (
    listeners.size >= 280 ||
    [...listeners].filter((item) => item.user === user.id).length >= 4
  )
    return new Response("Chat is at capacity.", { status: 429 });
  if (!shutdownHandlersRegistered) {
    shutdownHandlersRegistered = true;
    process.once("SIGTERM", drainConnections);
    process.once("SIGINT", drainConnections);
  }
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let ended = false;
      const listener: Listener = {
        id: randomUUID(),
        session: sessionToken(request),
        room: "",
        subscriptionAware:
          new URL(request.url).searchParams.get("protocol") === "rooms-v2",
        batchAware: new URL(request.url).searchParams.get("batch") === "1",
        user: user.id,
        send(event, data) {
          if (ended) return;
          try {
            if (controller.desiredSize !== null && controller.desiredSize < -20)
              return listener.close();
            let frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
            if (event === "room-messages-deleted" && !listener.batchAware) {
              const update = data as { room: string; messages: number[] };
              // Encode the bounded legacy burst once. Separate enqueues can
              // falsely trip slow-client protection during a single action.
              frame = update.messages
                .map(
                  (message) =>
                    `event: room-message-deleted\ndata: ${JSON.stringify({ room: update.room, message })}\n\n`,
                )
                .join("");
            }
            controller.enqueue(encoder.encode(frame));
          } catch {
            listener.close();
          }
        },
        close() {
          if (ended) return;
          ended = true;
          clearInterval(heartbeat);
          clearTimeout(lifetime);
          request.signal.removeEventListener("abort", listener.close);
          listeners.delete(listener);
          try {
            controller.close();
          } catch {}
          broadcast("online", connected());
        },
      };
      cleanup = listener.close;
      let policy = JSON.stringify(communityState(user.id).restrictions);
      const heartbeat = setInterval(() => {
        if (
          request.headers.has("cookie") &&
          authenticatedPlayer(request)?.id !== user.id
        ) {
          listener.close();
          return;
        }
        listener.send("heartbeat", null);
        const next = communityState(user.id);
        const key = JSON.stringify(next.restrictions);
        if (key !== policy) {
          policy = key;
          listener.send("community-policy", next);
        }
      }, 15000);
      const lifetime = setTimeout(listener.close, 240000);
      listeners.add(listener);
      request.signal.addEventListener("abort", listener.close, { once: true });
      listener.send("snapshot", {
        connection: listener.id,
        user: user.id,
        name: user.name,
        messages: (() => {
          try {
            assertCommunityAction(user, "access");
            return history();
          } catch {
            return [];
          }
        })(),
        room: roomControls(),
        policy: communityState(user.id),
        warning:
          db()
            .prepare("SELECT text FROM player_warnings WHERE user=?")
            .get(user.id)?.text ?? null,
        online: connected(),
      });
      broadcast("online", connected());
      if (request.signal.aborted) listener.close();
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const unsafeName =
  /(?:admin|moderator|system|staff|owner|official|support|getmoremath|nigg|fuck|shit|bitch|cunt)/i;
export function rename(user: User, requested: unknown) {
  if (typeof requested !== "string") throw new Error("Enter a display name.");
  const current = getUser(user.id);
  if (!current) throw new Error("Reconnect to community chat.");
  const reset = requested.toLowerCase() === "reset";
  const name = reset ? anonymousName(current.name) : requested;
  if (!/^[a-z0-9_-]{1,20}$/i.test(name))
    throw new Error("Use up to 20 letters, numbers, underscores or hyphens.");
  if (
    !reset &&
    (unsafeName.test(name.replace(/[_-]/g, "")) || /^anonymous/i.test(name))
  )
    throw new Error("That name is reserved or inappropriate.");
  const now = Date.now();
  db().exec("BEGIN IMMEDIATE");
  try {
    if (
      db()
        .prepare(
          "SELECT 1 FROM players WHERE name=? COLLATE NOCASE AND id<>? UNION ALL SELECT 1 FROM player_accounts WHERE username=? COLLATE NOCASE AND user<>? LIMIT 1",
        )
        .get(name, user.id, name, user.id)
    )
      throw new Error(
        "That display name is already in use or reserved by an account.",
      );
    if (name !== current.name) rememberName(user.id, current.name, now);
    db()
      .prepare("UPDATE players SET name=?,seen=? WHERE id=?")
      .run(name, now, user.id);
    db()
      .prepare(
        "UPDATE player_accounts SET moderator_name=CASE WHEN role='community_moderator' THEN ? ELSE moderator_name END WHERE user=?",
      )
      .run(name, user.id);
    db().exec("COMMIT");
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
  for (const listener of listeners)
    if (listener.user === user.id) listener.send("name", name);
  if (name !== current.name)
    broadcast("renamed", { from: current.name, to: name });
  return name;
}

function clean(input: unknown, limit = 500) {
  if (typeof input !== "string") throw new Error("Enter text.");
  const text = input
    .replace(/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim();
  if (!text || text.length > limit)
    throw new Error(`Enter 1 to ${limit} characters.`);
  return text;
}

export function post(
  user: User,
  input: unknown,
  nonce: unknown,
  announcement = false,
) {
  const now = Date.now();
  if (!announcement) assertCommunityAction(user, "send");
  if (typeof nonce !== "string" || !/^[a-f0-9-]{36}$/i.test(nonce))
    throw new Error("Invalid message ID.");
  if (
    db()
      .prepare("SELECT 1 FROM messages WHERE user=? AND nonce=?")
      .get(user.id, nonce)
  )
    return;
  if (!announcement) enforceMessageBudget(user.id, now);
  if (!announcement) {
    const settings = roomControls();
    if (settings.locked) throw new Error("Global Chat is temporarily paused.");
    if (
      settings.slow &&
      db()
        .prepare("SELECT 1 FROM messages WHERE user=? AND created>? LIMIT 1")
        .get(user.id, now - settings.slow * 1000)
    )
      throw new Error(
        `Slow mode is on. Wait ${settings.slow} seconds between messages.`,
      );
  }
  const text = announcement ? clean(input) : communityMessage(input);
  if (
    !announcement &&
    db()
      .prepare(
        `SELECT 1 FROM (SELECT lower(text) AS body,created FROM messages
    WHERE user=? ORDER BY id DESC LIMIT 10) WHERE body=lower(?) AND created>?`,
      )
      .get(user.id, text, now - 30000)
  )
    throw new Error("You recently sent that message.");
  const result = db()
    .prepare(
      "INSERT INTO messages(user,nonce,name,text,created,announcement) VALUES(?,?,?,?,?,?)",
    )
    .run(user.id, nonce, user.name, text, now, Number(announcement));
  const id = Number(result.lastInsertRowid);
  db()
    .prepare("DELETE FROM messages WHERE id <= ?")
    .run(id - 1500);
  db()
    .prepare("DELETE FROM hidden_messages WHERE id<=?")
    .run(id - 1500);
  if (
    db()
      .prepare("UPDATE room_controls SET pinned=NULL WHERE pinned<=?")
      .run(id - 1500).changes
  )
    broadcast("room", roomControls());
  broadcast("message", {
    id,
    name: user.name,
    text,
    created: now,
    announcement: Number(announcement),
  });
}

export function report(user: User, message: number, reason: unknown) {
  const row = db()
    .prepare("SELECT user,text FROM messages WHERE id=? AND announcement=0")
    .get(message);
  if (!row) throw new Error("Select a recent player message.");
  if (row.user === user.id)
    throw new Error("Choose a message from another player.");
  db().exec("BEGIN IMMEDIATE");
  try {
    if (
      db()
        .prepare("SELECT 1 FROM reports WHERE reporter=? AND message=?")
        .get(user.id, message)
    ) {
      db().exec("COMMIT");
      return false;
    }
    if (
      Number(
        db()
          .prepare("SELECT COUNT(*) AS count FROM reports WHERE resolved=0")
          .get()?.count,
      ) >= 3000
    )
      throw new Error("Report queue is full. Try again later.");
    const result = db()
      .prepare(
        "INSERT OR IGNORE INTO reports(reporter,user,message,text,reason,created) VALUES(?,?,?,?,?,?)",
      )
      .run(
        user.id,
        String(row.user),
        message,
        String(row.text),
        clean(reason, 250),
        Date.now(),
      );
    db().exec("COMMIT");
    return result.changes > 0;
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
}

export function isAdmin(request: Request) {
  const expected = process.env.PLAYER_CHAT_ADMIN_HASH;
  const supplied = request.headers.get("x-player-moderator-key");
  return (
    !!expected &&
    /^[a-f0-9]{64}$/.test(expected) &&
    !!supplied &&
    /^[a-f0-9]{64}$/.test(supplied) &&
    timingSafeEqual(
      Buffer.from(expected, "hex"),
      createHash("sha256").update(supplied).digest(),
    )
  );
}

export function isCommunityModerator(userId: string) {
  return Boolean(
    db()
      .prepare(
        "SELECT 1 FROM player_accounts WHERE user=? AND role='community_moderator'",
      )
      .get(userId),
  );
}

export function siteStatus(): SiteStatus {
  const result: SiteStatus = { notice: null, pauses: {} };
  if (!process.env.PLAYER_CHAT_DB) return result;
  const rows = db()
    .prepare("SELECT key,text,tone,until FROM site_policy WHERE until>?")
    .all(Date.now());
  for (const row of rows) {
    if (row.key === "notice")
      result.notice = {
        text: String(row.text),
        tone: row.tone === "warning" ? "warning" : "info",
        until: Number(row.until),
      };
    else if (
      typeof row.key === "string" &&
      Object.hasOwn(siteFeatures, row.key)
    )
      result.pauses[row.key as SiteFeature] = Number(row.until);
  }
  return result;
}

export function featurePause(feature: SiteFeature) {
  if (!process.env.PLAYER_CHAT_DB) return null;
  const row = db()
    .prepare("SELECT until FROM site_policy WHERE key=? AND until>?")
    .get(feature, Date.now());
  if (!row) return null;
  return Response.json(
    { error: `${siteFeatures[feature]} is temporarily paused by moderators.` },
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": String(
          Math.max(1, Math.ceil((Number(row.until) - Date.now()) / 1000)),
        ),
      },
    },
  );
}

function applySitePolicy(
  action: string,
  target: unknown,
  value: unknown,
  now: number,
) {
  if (action === "site-clear") {
    db().exec("DELETE FROM site_policy WHERE key='notice'");
    return "Site notice";
  }
  if (action === "site-notice") {
    if (!value || typeof value !== "object")
      throw new Error("Enter a valid notice.");
    const { text, tone, minutes } = value as Record<string, unknown>;
    if (
      (tone !== "info" && tone !== "warning") ||
      typeof minutes !== "number" ||
      ![15, 60, 360, 1440].includes(minutes)
    )
      throw new Error("Select a notice style and duration.");
    db()
      .prepare(
        "INSERT OR REPLACE INTO site_policy(key,text,tone,until) VALUES('notice',?,?,?)",
      )
      .run(clean(text, 240), tone, now + minutes * 60000);
    return "Site notice";
  }
  if (typeof target !== "string" || !Object.hasOwn(siteFeatures, target))
    throw new Error("Select a site feature.");
  if (action === "site-resume")
    db().prepare("DELETE FROM site_policy WHERE key=?").run(target);
  else {
    if (typeof value !== "number" || ![5, 15, 60, 360].includes(value))
      throw new Error("Select a pause duration.");
    db()
      .prepare("INSERT OR REPLACE INTO site_policy(key,until) VALUES(?,?)")
      .run(target, now + value * 60000);
  }
  return siteFeatures[target as SiteFeature];
}

export function review(
  includePrivate = true,
  visibility: {
    reports?: boolean;
    messages?: boolean;
    notes?: boolean;
    users?: boolean;
    restrictions?: boolean;
    audit?: boolean;
  } = {},
) {
  ensurePlayerRooms();
  const asOf = Date.now();
  const canRead = {
    reports: visibility.reports ?? true,
    messages: visibility.messages ?? true,
    notes: visibility.notes ?? true,
    users: visibility.users ?? true,
    restrictions: visibility.restrictions ?? true,
    audit: visibility.audit ?? true,
  };
  const reportPage = canRead.reports
    ? readMainReportPage(null)
    : { reports: [], next: null };
  return {
    asOf,
    community: communityOverview(includePrivate),
    publicRooms: db()
      .prepare(
        "SELECT r.id,r.name FROM player_chat_rooms r JOIN community_room_settings s ON s.room=r.id WHERE s.deleted IS NULL AND (s.visibility='public' OR ?=1) ORDER BY r.name LIMIT 100",
      )
      .all(Number(includePrivate)),
    online: connected(),
    site: siteStatus(),
    room: roomControls(),
    totals: {
      openReports: canRead.reports
        ? (
            db()
              .prepare("SELECT count(*) AS count FROM reports WHERE resolved=0")
              .get() as { count: number }
          ).count
        : 0,
      restrictedPlayers: canRead.restrictions
        ? (
            db()
              .prepare(
                "SELECT count(*) AS count FROM players WHERE mute>? OR ban>?",
              )
              .get(asOf, asOf) as { count: number }
          ).count
        : 0,
    },
    players: canRead.users
      ? db()
          .prepare(
            "SELECT players.id,players.name,players.seen,players.mute,players.ban,player_labels.label,player_accounts.username,coalesce(player_accounts.role,'guest') AS role,player_accounts.moderator_name AS moderatorName FROM players LEFT JOIN player_labels ON player_labels.user=players.id LEFT JOIN player_accounts ON player_accounts.user=players.id ORDER BY players.seen DESC LIMIT 300",
          )
          .all()
      : [],
    playerStats: canRead.users
      ? db()
          .prepare(
            `SELECT players.id,
          (SELECT count(*) FROM messages WHERE messages.user=players.id) AS messages,
          (SELECT count(*) FROM messages WHERE messages.user=players.id AND messages.created>?) AS recentMessages,
          ${canRead.reports ? "(SELECT count(*) FROM reports WHERE reports.user=players.id)" : "0"} AS reports,
          (SELECT count(*) FROM player_chat_room_messages WHERE player_chat_room_messages.user=players.id) AS roomMessages
         FROM players ORDER BY players.seen DESC LIMIT 300`,
          )
          .all(asOf - day * 7)
      : [],
    notes: canRead.notes
      ? db()
          .prepare(
            "SELECT id,user,text,created FROM player_notes ORDER BY id DESC LIMIT 100",
          )
          .all()
      : [],
    messages: canRead.messages
      ? db()
          .prepare(
            "SELECT id,user,name,text,created,announcement, EXISTS(SELECT 1 FROM hidden_messages WHERE id=messages.id) AS hidden FROM messages ORDER BY id DESC LIMIT 70",
          )
          .all()
      : [],
    reports: reportPage.reports,
    reportsNext: reportPage.next,
    audit: canRead.audit
      ? db()
          .prepare(
            "SELECT action,target,created FROM moderation ORDER BY id DESC LIMIT 60",
          )
          .all()
      : [],
    restricted: canRead.restrictions
      ? db()
          .prepare(
            "SELECT id,name,mute,ban FROM players WHERE mute>? OR ban>? LIMIT 100",
          )
          .all(asOf, asOf)
      : [],
  };
}

type MainReportCursor = { resolved: number; priority: number; id: number };
function readMainReportPage(before: MainReportCursor | null) {
  const after = before
    ? `WHERE (reports.resolved>? OR (reports.resolved=? AND coalesce(report_priority.level,0)<?)
       OR (reports.resolved=? AND coalesce(report_priority.level,0)=? AND reports.id<?))`
    : "";
  const cursor = before
    ? [
        before.resolved,
        before.resolved,
        before.priority,
        before.resolved,
        before.priority,
        before.id,
      ]
    : [];
  const rows = db()
    .prepare(
      `SELECT reports.id,user,message,text,reason,created,resolved, coalesce(report_priority.level,0) AS priority
       FROM reports LEFT JOIN report_priority USING(id) ${after}
       ORDER BY resolved,priority DESC,id DESC LIMIT 66`,
    )
    .all(...cursor) as Array<{
    id: number;
    resolved: number;
    priority: number;
  }>;
  const more = rows.length > 65;
  if (more) rows.pop();
  const last = rows.at(-1);
  return {
    reports: rows,
    next:
      more && last
        ? {
            resolved: last.resolved,
            priority: last.priority,
            id: last.id,
          }
        : null,
  };
}

export function administrativeReportPage(request: Request, value: unknown) {
  const admin = isAdmin(request),
    user = authenticatedPlayer(request);
  if (!admin) {
    if (!user || user.ban > Date.now() || !isCommunityModerator(user.id))
      throw new Error("Report review permission required.");
    assertCommunityAction(user, "access");
    if (
      !moderatorPermissions(user.id).some(
        (permission) =>
          permission === "reports.manage" || permission === "reports.priority",
      )
    )
      throw new Error("Report review permission required.");
  }
  let before: MainReportCursor | null = null;
  if (value !== undefined && value !== null) {
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error("Invalid report cursor.");
    const cursor = value as Record<string, unknown>;
    if (
      !Number.isSafeInteger(cursor.resolved) ||
      Number(cursor.resolved) < 0 ||
      Number(cursor.resolved) > 2 ||
      !Number.isSafeInteger(cursor.priority) ||
      ![0, 1].includes(Number(cursor.priority)) ||
      !Number.isSafeInteger(cursor.id) ||
      Number(cursor.id) < 1
    )
      throw new Error("Invalid report cursor.");
    before = {
      resolved: Number(cursor.resolved),
      priority: Number(cursor.priority),
      id: Number(cursor.id),
    };
  }
  const page = readMainReportPage(before),
    actor = user?.id ?? "key-administrator";
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,'main-chat','Authorized report review',?,?)",
    )
    .run(
      actor,
      "admin-reports-view",
      Date.now(),
      JSON.stringify({ count: page.reports.length, more: page.next !== null }),
    );
  return page;
}

export function moderate(
  action: string,
  target: unknown,
  value: unknown,
  actor?: WarningActor,
) {
  const now = Date.now();
  let auditTarget = String(target ?? "").slice(0, 36);
  if (action === "community-role") {
    const player = typeof target === "string" ? getUser(target) : undefined;
    if (!player || (value !== "player" && value !== "community_moderator"))
      throw new Error("Select a player and valid community role.");
    const account = db()
      .prepare("SELECT username FROM player_accounts WHERE user=?")
      .get(player.id) as { username: string } | undefined;
    if (!account)
      throw new Error("Only registered accounts can be community moderators.");
    db()
      .prepare(
        "UPDATE player_accounts SET role=?,moderator_name=? WHERE user=?",
      )
      .run(
        value,
        value === "community_moderator" ? player.name : null,
        player.id,
      );
    auditTarget =
      player.name +
      " · " +
      (value === "community_moderator"
        ? "community moderator added"
        : "community moderator removed");
  } else if (
    ["site-notice", "site-clear", "site-pause", "site-resume"].includes(action)
  ) {
    auditTarget = applySitePolicy(action, target, value, now);
    broadcast("site-status", siteStatus());
  } else if (action === "priority") {
    if (
      !Number.isSafeInteger(target) ||
      !db().prepare("SELECT 1 FROM reports WHERE id=?").get(Number(target)) ||
      (value !== 0 && value !== 1)
    )
      throw new Error("Select a report and priority.");
    db()
      .prepare("INSERT OR REPLACE INTO report_priority(id,level) VALUES(?,?)")
      .run(Number(target), value);
  } else if (action === "note-delete") {
    if (
      !Number.isSafeInteger(target) ||
      !db().prepare("DELETE FROM player_notes WHERE id=?").run(Number(target))
        .changes
    )
      throw new Error("Note not found.");
  } else if (action === "clear-room" || action === "delete-room") {
    ensurePlayerRooms();
    const roomId = typeof target === "string" ? target : "";
    const room = db()
      .prepare(
        "SELECT r.id,r.name,s.visibility FROM player_chat_rooms r JOIN community_room_settings s ON s.room=r.id WHERE r.id=?",
      )
      .get(roomId) as
      { id: string; name: string; visibility: string } | undefined;
    if (!room) throw new Error("Room not found.");
    if (action === "clear-room") {
      db()
        .prepare(
          "INSERT OR IGNORE INTO community_room_hidden(message,room,actor,created) SELECT id,room,'platform-moderator',? FROM player_chat_room_messages WHERE room=?",
        )
        .run(now, room.id);
      broadcast("room-cleared", room.id);
      auditTarget =
        room.visibility === "public"
          ? `${room.name} · messages cleared`
          : "Private room messages cleared";
    } else {
      db()
        .prepare("UPDATE community_room_settings SET deleted=? WHERE room=?")
        .run(now, room.id);
      broadcast("room-deleted", room.id);
      auditTarget =
        room.visibility === "public"
          ? `${room.name} · room deleted`
          : "Private room deleted";
    }
  } else if (action === "announce") {
    post(
      { id: "system", name: "System", mute: 0, ban: 0 },
      value,
      randomUUID(),
      true,
    );
    auditTarget = "Global Chat";
  } else if (["lock", "unlock", "slow", "unpin"].includes(action)) {
    if (action === "slow" && ![0, 5, 10, 30, 60].includes(value as number))
      throw new Error("Select a valid slow mode interval.");
    if (action === "unpin") db().exec("UPDATE room_controls SET pinned=NULL");
    else if (action === "slow")
      db()
        .prepare("UPDATE room_controls SET slow=?")
        .run(value as number);
    else
      db()
        .prepare("UPDATE room_controls SET locked=?")
        .run(Number(action === "lock"));
    auditTarget = action === "slow" ? `Global Chat · ${value}s` : "Global Chat";
    broadcast("room", roomControls());
  } else if (
    [
      "delete",
      "hide",
      "restore",
      "pin",
      "resolve",
      "reopen",
      "dismiss",
    ].includes(action)
  ) {
    const id = Number(target);
    if (!Number.isSafeInteger(id) || id < 1)
      throw new Error("Invalid selection.");
    if (["resolve", "reopen", "dismiss"].includes(action)) {
      const status = action === "resolve" ? 1 : action === "dismiss" ? 2 : 0;
      if (
        !db()
          .prepare("UPDATE reports SET resolved=? WHERE id=?")
          .run(status, id).changes
      )
        throw new Error("Report not found.");
    } else {
      const message = db()
        .prepare(
          "SELECT id,name,text,created,announcement FROM messages WHERE id=?",
        )
        .get(id);
      if (!message) throw new Error("Message not found.");
      if (action === "delete" || action === "hide") {
        if (action === "delete") {
          db().prepare("DELETE FROM messages WHERE id=?").run(id);
          db().prepare("DELETE FROM hidden_messages WHERE id=?").run(id);
        } else
          db()
            .prepare("INSERT OR IGNORE INTO hidden_messages(id) VALUES(?)")
            .run(id);
        db()
          .prepare("UPDATE room_controls SET pinned=NULL WHERE pinned=?")
          .run(id);
        broadcast("deleted", id);
        broadcast("room", roomControls());
      } else if (action === "restore") {
        if (
          db().prepare("DELETE FROM hidden_messages WHERE id=?").run(id).changes
        )
          broadcast("restored", message);
      } else {
        if (db().prepare("SELECT 1 FROM hidden_messages WHERE id=?").get(id))
          throw new Error("Restore that message before pinning.");
        db().prepare("UPDATE room_controls SET pinned=?").run(id);
        broadcast("room", roomControls());
      }
    }
  } else {
    const player = typeof target === "string" ? getUser(target) : undefined;
    if (!player) throw new Error("Player not found.");
    if (action === "reset-name") rename(player, "reset");
    else if (action === "set-name") rename(player, value);
    else if (action === "set-label") {
      const label = clean(value, 32);
      if (label.length < 2)
        throw new Error("Use at least 2 characters for a saved player label.");
      db()
        .prepare(
          "INSERT INTO player_labels(user,label,updated) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET label=excluded.label,updated=excluded.updated",
        )
        .run(player.id, label, now);
      auditTarget = player.name + " · label: " + label;
    } else if (action === "clear-label") {
      db().prepare("DELETE FROM player_labels WHERE user=?").run(player.id);
      auditTarget = player.name + " · saved label cleared";
    } else if (action === "warn") {
      const warning = clean(value, 250);
      recordWarning(player.id, warning, now, actor);
      for (const listener of listeners)
        if (listener.user === player.id) listener.send("warning", warning);
    } else if (action === "clear-warning") {
      recordWarningClear(player.id, now, actor);
      for (const listener of listeners)
        if (listener.user === player.id) listener.send("warning", null);
    } else if (action === "note") {
      const row = db()
        .prepare("INSERT INTO player_notes(user,text,created) VALUES(?,?,?)")
        .run(player.id, clean(value, 250), now);
      db()
        .prepare("DELETE FROM player_notes WHERE id<=?")
        .run(Number(row.lastInsertRowid) - 1500);
    } else if (action === "purge-player") {
      throw new Error(
        "Use the Purge Chat tool to preserve evidence and review the selection.",
      );
    } else if (action === "hide-player") {
      const rows = db()
        .prepare(
          "SELECT id FROM messages WHERE user=? AND id NOT IN (SELECT id FROM hidden_messages)",
        )
        .all(player.id);
      db()
        .prepare(
          "INSERT OR IGNORE INTO hidden_messages SELECT id FROM messages WHERE user=?",
        )
        .run(player.id);
      db().exec(
        "UPDATE room_controls SET pinned=NULL WHERE pinned IN (SELECT id FROM hidden_messages)",
      );
      broadcast(
        "purged",
        rows.map((row) => row.id),
      );
      broadcast("room", roomControls());
    } else {
      if (!["mute", "ban", "unmute", "unban"].includes(action))
        throw new Error("Unknown moderation action.");
      const column = action.endsWith("mute") ? "mute" : "ban";
      if (
        !action.startsWith("un") &&
        ![5, 15, 60, 360, 1440, 10080, "permanent"].includes(
          value as number | string,
        )
      )
        throw new Error("Select a restriction duration.");
      const until = action.startsWith("un")
        ? 0
        : value === "permanent"
          ? permanent
          : now + Number(value) * 60000;
      db()
        .prepare(`UPDATE players SET ${column}=? WHERE id=?`)
        .run(until, player.id);
      if (action === "ban")
        for (const listener of listeners)
          if (listener.user === player.id) {
            listener.send("banned", true);
            listener.close();
          }
    }
  }
  const row = db()
    .prepare("INSERT INTO moderation(action,target,created) VALUES(?,?,?)")
    .run(action, auditTarget, now);
  db()
    .prepare("DELETE FROM moderation WHERE id<=?")
    .run(Number(row.lastInsertRowid) - 1500);
  db()
    .prepare("DELETE FROM reports WHERE resolved<>0 AND created<?")
    .run(now - day * 90);
  db().exec(
    "DELETE FROM report_priority WHERE id NOT IN (SELECT id FROM reports)",
  );
}
