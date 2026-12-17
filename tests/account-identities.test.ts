// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import {
  db,
  session,
  registerAccount,
  rename,
  loginAccount,
  savedLoginName,
  subscribe,
  moderate,
  getUser,
} from "@/lib/player-chat/server";
import { issueSession, authenticatedPlayer } from "@/lib/player-chat/auth";
import {
  recentNames,
  nameHistoryRetention,
} from "@/lib/player-chat/name-history";
import {
  relationshipSearch,
  relationshipAccount,
} from "@/lib/player-chat/relationships";
import { createRoom, postRoomMessage } from "@/lib/player-chat/rooms";
import { issueRestriction } from "@/lib/player-chat/policy";
import { POST } from "@/app/api/player-chat/route";
const key = "e".repeat(64),
  origin = "https://example.test",
  password = "Fixture password for testing 123";
const unique = (prefix: string) => prefix + randomUUID().slice(0, 8);
const admin = () =>
  new Request(origin + "/api/player-chat", {
    headers: { "X-Player-Moderator-Key": key },
  });
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
});
function account() {
  const user = session("");
  const username = unique("Login");
  registerAccount(user.id, username, password);
  return { user: getUser(user.id)!, username };
}
it("allows administrators to set a public username without changing the saved login name", () => {
  const { user, username } = account();
  const publicName = unique("PublicName");
  moderate("set-name", user.id, publicName);
  expect(getUser(user.id)!.name).toBe(publicName);
  expect(savedLoginName(user.id)).toBe(username);
  expect(loginAccount(username, password).name).toBe(publicName);
  expect(() => loginAccount(publicName, password)).toThrow("Invalid");
});
it("keeps permanent login, password hash/salt, permissions and sessions when display names change or reset", () => {
  const { user, username } = account();
  db()
    .prepare(
      "UPDATE player_accounts SET role='community_moderator',moderator_name=? WHERE user=?",
    )
    .run(user.name, user.id);
  const token = issueSession(user.id),
    before = db()
      .prepare("SELECT * FROM player_accounts WHERE user=?")
      .get(user.id)!;
  const display = unique("Alias");
  rename(user, display);
  const after = db()
    .prepare("SELECT * FROM player_accounts WHERE user=?")
    .get(user.id)!;
  expect(after).toEqual({ ...before, moderator_name: display });
  expect(savedLoginName(user.id)).toBe(username);
  expect(loginAccount(username, password).name).toBe(display);
  expect(() => loginAccount(display, password)).toThrow("Invalid");
  const reset = rename(user, "reset");
  expect(reset).toMatch(/^Anonymous\d+$/);
  expect(savedLoginName(user.id)).toBe(username);
  expect(loginAccount(username, password).id).toBe(user.id);
  expect(
    authenticatedPlayer(
      new Request(origin, { headers: { cookie: `player-chat-id=${token}` } }),
    )!.id,
  ).toBe(user.id);
});
it("reserves saved login names against public alias impersonation and duplicate registrations", () => {
  const { user, username } = account();
  rename(user, unique("Different"));
  const guest = session("");
  expect(() => rename(guest, username.toLowerCase())).toThrow("reserved");
  expect(() => registerAccount(guest.id, username, password)).toThrow(
    "already in use",
  );
  expect(
    db().prepare("SELECT 1 FROM player_accounts WHERE user=?").get(guest.id),
  ).toBeUndefined();
  expect(getUser(guest.id)!.name).toBe(guest.name);
});
it("preserves stable room, warning and sanction associations across renames", () => {
  const { user } = account(),
    room = createRoom(user, unique("Identity"));
  db()
    .prepare(
      "INSERT INTO player_warnings(user,text,created) VALUES(?,'Reviewed warning',?)",
    )
    .run(user.id, Date.now());
  issueRestriction("key-administrator", {
    kind: "mute",
    scope: "platform",
    target: user.id,
    reason: "Existing sanction must survive display changes.",
    minutes: 15,
  });
  rename(user, unique("Changed"));
  expect(
    db().prepare("SELECT owner FROM player_chat_rooms WHERE id=?").get(room.id)!
      .owner,
  ).toBe(user.id);
  expect(
    db().prepare("SELECT 1 FROM player_warnings WHERE user=?").get(user.id),
  ).toBeDefined();
  expect(() =>
    postRoomMessage(
      getUser(user.id)!,
      room.id,
      "Renaming must never remove a mute",
      randomUUID(),
    ),
  ).toThrow(/restricted|muted/i);
});
it("records authoritative previous names with stale caller objects and bounds history to 20 changes", () => {
  const { user } = account();
  const prefix = unique("Past");
  for (let i = 0; i < 27; i++) rename(user, prefix + i);
  const history = recentNames([user.id]);
  expect(history).toHaveLength(20);
  expect(history[0].name).toBe(prefix + 25);
  expect(history.at(-1)!.name).toBe(prefix + 6);
  expect(
    db()
      .prepare("SELECT count(*) AS n FROM community_name_history WHERE user=?")
      .get(user.id)!.n,
  ).toBe(20);
});
it("restricts retained-name search/profile to administrators and does not fabricate earlier names", () => {
  const { user } = account();
  const old = user.name;
  rename(user, unique("Current"));
  const found = relationshipSearch(admin(), { query: old });
  expect(found.some((a) => a.id === user.id)).toBe(true);
  expect(
    relationshipAccount(admin(), user.id).previousNames.some(
      (n) => n.name === old,
    ),
  ).toBe(true);
  expect(() => relationshipAccount(new Request(origin), user.id)).toThrow(
    "administrator",
  );
  const legacy = session("");
  expect(recentNames([legacy.id])).toEqual([]);
});
it("expires old retained aliases on reads and subsequent writes", () => {
  const { user } = account();
  const expired = unique("Expired");
  db()
    .prepare(
      "INSERT INTO community_name_history(user,name,changed) VALUES(?,?,?)",
    )
    .run(user.id, expired, Date.now() - nameHistoryRetention - 1000);
  expect(recentNames([user.id]).some((n) => n.name === expired)).toBe(false);
  expect(relationshipSearch(admin(), { query: expired })).toHaveLength(0);
  rename(user, unique("Fresh"));
  expect(
    db()
      .prepare("SELECT 1 FROM community_name_history WHERE user=? AND name=?")
      .get(user.id, expired),
  ).toBeUndefined();
});
it("returns the private login name only for the authenticated identity and rejects unauthorized history requests", async () => {
  const { user, username } = account(),
    token = issueSession(user.id);
  rename(user, unique("Visible"));
  const call = (value: unknown, cookie = token) =>
    POST(
      new Request(origin + "/api/player-chat", {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          cookie: `player-chat-id=${cookie}`,
        },
        body: JSON.stringify(value),
      }),
    );
  const response = await call({ op: "session", version: "1" });
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.loginName).toBe(username);
  expect(body.name).not.toBe(username);
  const denied = await call({
    op: "admin",
    action: "relationship-account",
    target: user.id,
  });
  expect(denied.status).toBe(403);
  const guest = await call(
    { op: "session", version: "1", target: user.id },
    "",
  );
  expect((await guest.json()).loginName).toBeNull();
});
it("enforces platform access restrictions on account registration without removing the restriction", async () => {
  const user = session(""),
    token = issueSession(user.id);
  issueRestriction("key-administrator", {
    kind: "ban",
    scope: "platform",
    target: user.id,
    reason: "An access ban cannot be bypassed through account creation.",
    minutes: 15,
  });
  const response = await POST(
    new Request(origin + "/api/player-chat", {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        cookie: `player-chat-id=${token}`,
      },
      body: JSON.stringify({
        op: "register",
        username: unique("Blocked"),
        password,
      }),
    }),
  );
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/restricted/);
  expect(
    db().prepare("SELECT 1 FROM player_accounts WHERE user=?").get(user.id),
  ).toBeUndefined();
});

it("sends account registration details only to that identity's authenticated streams", async () => {
  const owner = session(""),
    outsider = session("");
  const observers: {
    controller: AbortController;
    frames: string[];
    task: Promise<void>;
  }[] = [];
  try {
    for (const user of [owner, outsider]) {
      const controller = new AbortController();
      const token = issueSession(user.id);
      const response = subscribe(
        user,
        new Request(origin + "/api/player-chat?protocol=rooms-v2", {
          headers: { cookie: `player-chat-id=${token}` },
          signal: controller.signal,
        }),
      );
      const reader = response.body!.getReader(),
        frames: string[] = [];
      const task = (async () => {
        for (;;) {
          const value = await reader.read();
          if (value.done) return;
          frames.push(new TextDecoder().decode(value.value));
        }
      })();
      observers.push({ controller, frames, task });
    }
    registerAccount(owner.id, unique("Private"), password);
    await new Promise((r) => setTimeout(r, 20));
    expect(
      observers[0].frames.some((frame) => frame.includes("event: account")),
    ).toBe(true);
    expect(
      observers[1].frames.some((frame) => frame.includes("event: account")),
    ).toBe(false);
  } finally {
    for (const observer of observers) observer.controller.abort();
    await Promise.all(observers.map((observer) => observer.task));
  }
});

it("protects saved sign-in names even from older username-mutating code paths", () => {
  const { user, username } = account();
  expect(() =>
    db()
      .prepare("UPDATE player_accounts SET username=? WHERE user=?")
      .run(unique("Other"), user.id),
  ).toThrow("permanent");
  expect(savedLoginName(user.id)).toBe(username);
  expect(loginAccount(username, password).id).toBe(user.id);
  rename(user, unique("Allowed"));
  expect(savedLoginName(user.id)).toBe(username);
});

it("uses the current public alias for moderator promotion without changing the saved login name", () => {
  const { user, username } = account();
  const display = unique("Visible");
  rename(user, display);
  moderate("community-role", user.id, "community_moderator");
  const accountRow = db()
    .prepare(
      "SELECT username,moderator_name,role FROM player_accounts WHERE user=?",
    )
    .get(user.id)!;
  expect(accountRow.username).toBe(username);
  expect(accountRow.moderator_name).toBe(display);
  expect(accountRow.role).toBe("community_moderator");
});
