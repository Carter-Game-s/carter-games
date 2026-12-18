import { purgeChat } from "@/lib/player-chat/purge";
import {
  ownWarningHistory,
  administrativeWarningHistory,
} from "@/lib/player-chat/warning-history";
import {
  moderatorPermissions,
  permissionRoster,
  permissionProfile,
  changeModeratorPermission,
} from "@/lib/player-chat/moderator-permissions";
import { permissionForModeratorAction } from "@/lib/player-chat/moderator-permission-types";
import {
  listCases,
  caseDetail,
  caseHistory,
  createCase,
  updateCase,
  noteCase,
  linkCase,
} from "@/lib/player-chat/cases";
import {
  administrativeRooms,
  administrativeAudit,
  administrativePlayerSearch,
  administrativePlayerRestrictions,
  administrativePlayerNameHistory,
  administrativeRoomMessages,
} from "@/lib/player-chat/admin-workspace";
import {
  relationshipGraph,
  relationshipAccount,
  relationshipSearch,
  relationshipDetail,
  createRelationship,
  reviewRelationship,
} from "@/lib/player-chat/relationships";
import {
  assertCommunityAction,
  issueRestriction,
  revokeRestriction,
} from "@/lib/player-chat/policy";
import {
  authenticatedPlayer,
  issueSession,
  migrateGuest,
  revokeSession,
  sessionToken,
} from "@/lib/player-chat/auth";
import { allowRequest, sameOrigin } from "@/lib/proxy/security";
import {
  connected,
  selectRoomConnection,
  disconnectPlayer,
  history,
  isAdmin,
  isCommunityModerator,
  loginAccount,
  savedLoginName,
  moderate,
  registerAccount,
  post,
  rename,
  report,
  administrativeReportPage,
  review,
  session,
  subscribe,
} from "@/lib/player-chat/server";
import {
  createRoom,
  privateRoomsEnabled,
  roomCapabilities,
  pinnedRoomMessage,
  joinRoom,
  leaveRoom,
  roomInfo,
  createInvite,
  acceptInvite,
  roomPreference,
  manageRoom,
  reportRoomMessage,
  listRooms,
  postRoomMessage,
  roomHistory,
  visibleRoomMessages,
} from "@/lib/player-chat/rooms";
import { agreementVersion } from "@/lib/player-chat/rules";
import {
  readEntertainmentPreferences,
  saveEntertainmentPreferences,
  validEntertainmentPreferences,
} from "@/lib/media/preferences";
import {
  connectPreloaderAdmin,
  controlPreloader,
  preloaderAdminProgress,
} from "@/lib/player-chat/game-infrastructure";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const cookie = "player-chat-id";

function json(
  value: unknown,
  status = 200,
  extra: Record<string, string> = {},
) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store", ...extra },
  });
}

export async function GET(request: Request) {
  if (!process.env.PLAYER_CHAT_DB)
    return json({ error: "Chat is unavailable." }, 503);
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin")
    return json({ error: "Same-origin access required." }, 403);
  if (new URL(request.url).searchParams.get("capability-health") === "1")
    return json({ protocol: "moderator-capabilities-v1" });
  const user = authenticatedPlayer(request);
  if (new URL(request.url).searchParams.has("my-warnings")) {
    if (!user) return json({ error: "Player access is unavailable." }, 403);
    if (!allowRequest("own-warning-history:" + user.id, 30))
      return json({ error: "Slow down." }, 429);
    const before = new URL(request.url).searchParams.get("before");
    try {
      return json(
        ownWarningHistory(
          request,
          before === null ? {} : { before: Number(before) },
        ),
      );
    } catch (error) {
      return json({ error: (error as Error).message }, 400);
    }
  }
  if (!user || user.ban > Date.now())
    return json({ error: "Player access is unavailable." }, 403);
  const params = new URL(request.url).searchParams;
  try {
    assertCommunityAction(
      user,
      "access",
      params.get("room") ?? (params.has("before") ? "" : "*"),
    );
  } catch (error) {
    return json({ error: (error as Error).message }, 403);
  }
  if (params.get("rooms") === "1")
    return json({
      rooms: listRooms(user),
      privateRoomsEnabled: privateRoomsEnabled(),
    });
  if (params.has("info")) {
    try {
      return json({ info: roomInfo(user, params.get("info")) });
    } catch (error) {
      return json({ error: (error as Error).message }, 403);
    }
  }
  const room = params.get("room");
  if (room !== null) {
    if (!allowRequest("player-chat-room-history:" + user.id, 30))
      return json({ error: "Slow down." }, 429);
    try {
      const before = params.get("before");
      const cursor = before === null ? Number.MAX_SAFE_INTEGER : Number(before);
      const messages = roomHistory(user, room, cursor);
      if (before === null)
        selectRoomConnection(user, request, params.get("connection"), room);
      return json({
        messages,
        ...(params.has("known")
          ? {
              visibleKnown: visibleRoomMessages(
                user,
                room,
                params.get("known")!,
              ),
            }
          : {}),
        permissions: roomCapabilities(user, room),
        pinned: pinnedRoomMessage(user, room),
      });
    } catch (error) {
      return json({ error: (error as Error).message }, 400);
    }
  }
  const before = params.get("before");
  if (before !== null) {
    if (!allowRequest("player-chat-history:" + user.id, 20))
      return json({ error: "Slow down." }, 429);
    const id = Number(before);
    if (!Number.isSafeInteger(id) || id < 1)
      return json({ error: "Invalid history cursor." }, 400);
    if (id === Number.MAX_SAFE_INTEGER)
      selectRoomConnection(user, request, params.get("connection"), "");
    return json({ messages: history(id) });
  }
  return subscribe(user, request);
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return json({ error: "Same-origin access required." }, 403);
  if (!process.env.PLAYER_CHAT_DB)
    return json({ error: "Chat is unavailable." }, 503);
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if (!allowRequest("player-chat-request:" + ip, 120))
    return json({ error: "Chat is busy. Try again shortly." }, 429);
  try {
    const reader = request.body?.getReader();
    if (!reader) return json({ error: "Missing request." }, 400);
    const decoder = new TextDecoder();
    let size = 0;
    let text = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 8192) {
        await reader.cancel();
        return json({ error: "Request is too large." }, 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(text + decoder.decode()) as Record<
      string,
      unknown
    > | null;
    if (!data || typeof data !== "object")
      return json({ error: "Invalid request." }, 400);
    if (data.op === "admin") {
      const fullAdmin = isAdmin(request);
      const moderator = authenticatedPlayer(request);
      const communityModerator =
        !fullAdmin &&
        !!moderator &&
        moderator.ban <= Date.now() &&
        isCommunityModerator(moderator.id);
      if (communityModerator) {
        try {
          assertCommunityAction(moderator!, "access");
        } catch {
          return json({ error: "Moderator access is restricted." }, 403);
        }
      }
      if (!fullAdmin && !communityModerator) {
        if (!allowRequest("player-chat-admin-denied:" + ip, 12))
          return json({ error: "Slow down." }, 429);
        return json({ error: "Moderator authorization required." }, 403);
      }
      const action = typeof data.action === "string" ? data.action : "";
      const actor = authenticatedPlayer(request)?.id ?? "key-administrator";
      const permissions = communityModerator
        ? moderatorPermissions(moderator!.id)
        : [];
      if (communityModerator && !permissions.includes("dashboard"))
        return json(
          { error: "Your moderator dashboard permission is restricted." },
          403,
        );
      if (communityModerator && action === "admin-report-page") {
        if (
          !permissions.includes("reports.manage") &&
          !permissions.includes("reports.priority")
        )
          return json(
            { error: "Your moderator permissions do not allow this action." },
            403,
          );
      } else if (communityModerator && action) {
        const required = permissionForModeratorAction(action);
        if (!required || !permissions.includes(required))
          return json(
            { error: "Your moderator permissions do not allow this action." },
            403,
          );
      }
      if (!fullAdmin && (action === "set-name" || action === "reset-name"))
        return json(
          { error: "Full administrator authorization required." },
          403,
        );
      if (
        action === "game-infrastructure-connect" ||
        action === "game-infrastructure-control" ||
        action === "game-infrastructure-disconnect"
      ) {
        if (!fullAdmin)
          return json(
            { error: "Full administrator authorization required." },
            403,
          );
        if (
          !allowRequest(
            "game-infrastructure-control:" + actor,
            action === "game-infrastructure-connect" ? 6 : 30,
          )
        )
          return json({ error: "Slow down." }, 429);
        try {
          if (action === "game-infrastructure-connect")
            return json(await connectPreloaderAdmin(actor, data.password));
          if (action === "game-infrastructure-disconnect")
            return json(await controlPreloader(actor, "disconnect"));
          return json(await controlPreloader(actor, data.control, data.slug));
        } catch (error) {
          return json(
            {
              error:
                error instanceof Error
                  ? error.message.slice(0, 200)
                  : "Preloader control failed.",
            },
            409,
          );
        }
      }
      if (action === "game-infrastructure-status") {
        if (!fullAdmin)
          return json(
            { error: "Full administrator authorization required." },
            403,
          );
        if (!allowRequest("game-infrastructure-status:" + actor, 30))
          return json({ error: "Slow down." }, 429);
        try {
          // The loader dashboard is a read-only, loopback-only service. Never
          // accept a URL or port from the browser here (SSRF protection).
          const response = await fetch("http://127.0.0.1:8082/stats", {
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(3000),
          });
          if (!response.ok)
            return json({ error: "Game loader status is unavailable." }, 503);
          const length = Number(response.headers.get("content-length") ?? 0);
          if (length > 2_000_000)
            return json(
              { error: "Game loader status response is too large." },
              502,
            );
          const stats: unknown = await response.json();
          if (
            !stats ||
            typeof stats !== "object" ||
            (stats as { service?: unknown }).service !==
              "Carter Games Preloader" ||
            !Array.isArray((stats as { games?: unknown }).games)
          )
            return json(
              { error: "Game loader returned an invalid status." },
              502,
            );
          let control = null;
          try {
            control = await preloaderAdminProgress(actor);
          } catch {
            // Read-only loader status remains useful while admin control is offline.
          }
          return json({ stats, control });
        } catch {
          return json({ error: "Game loader status is unavailable." }, 503);
        }
      }
      if (
        communityModerator &&
        action === "clear-room" &&
        typeof data.target === "string"
      ) {
        const info = roomInfo(moderator!, data.target);
        if (info.room.visibility !== "public")
          return json(
            { error: "Private-room moderation requires a full administrator." },
            403,
          );
      }
      if (
        communityModerator &&
        ["mute", "unmute", "warn", "warning-history"].includes(action) &&
        typeof data.target === "string" &&
        isCommunityModerator(data.target)
      )
        return json(
          {
            error:
              "A full administrator must review actions involving moderators.",
          },
          403,
        );
      if (action === "purge-preview" || action === "purge-apply") {
        if (!allowRequest("chat-purge:" + actor, 30))
          return json({ error: "Slow down." }, 429);
        return json(
          purgeChat(data.value, actor, fullAdmin, action === "purge-apply"),
        );
      }
      if (action === "admin-report-page") {
        if (!allowRequest("admin-report-page:" + actor, 60))
          return json({ error: "Slow down." }, 429);
        return json(administrativeReportPage(request, data.value));
      }
      if (action === "warning-history") {
        if (!allowRequest("admin-warning-history:" + actor, 30))
          return json({ error: "Slow down." }, 429);
        return json(
          administrativeWarningHistory(request, data.target, data.value),
        );
      }
      if (action === "moderator-permission-roster")
        return json(permissionRoster(request, data.value));
      if (action === "moderator-permission-profile")
        return json(permissionProfile(request, data.target));
      if (action === "moderator-permission-set")
        return json(changeModeratorPermission(request, data.value));
      if (action === "admin-player-search") {
        if (!fullAdmin)
          return json(
            { error: "Full administrator authorization required." },
            403,
          );
        if (!allowRequest("admin-player-search:" + actor, 30))
          return json({ error: "Slow down." }, 429);
        return json(administrativePlayerSearch(request, data.value));
      }
      if (action === "admin-player-restrictions") {
        if (!fullAdmin)
          return json(
            { error: "Full administrator authorization required." },
            403,
          );
        if (!allowRequest("admin-player-restrictions:" + actor, 30))
          return json({ error: "Slow down." }, 429);
        return json(
          administrativePlayerRestrictions(request, data.target, data.value),
        );
      }
      if (action === "admin-player-name-history") {
        if (!fullAdmin)
          return json(
            { error: "Full administrator authorization required." },
            403,
          );
        if (!allowRequest("admin-player-name-history:" + actor, 30))
          return json({ error: "Slow down." }, 429);
        return json(administrativePlayerNameHistory(request, data.target));
      }
      if (action.startsWith("case-")) {
        if (!fullAdmin)
          return json(
            { error: "Full administrator authorization required." },
            403,
          );
        if (!allowRequest("moderation-cases:" + actor, 60))
          return json({ error: "Slow down." }, 429);
        if (action === "case-list")
          return json(listCases(request, data.value ?? {}));
        if (action === "case-history")
          return json(caseHistory(request, data.value));
        if (action === "case-detail")
          return json({ detail: caseDetail(request, data.target) });
        if (action === "case-create")
          return json({ detail: createCase(request, data.value) });
        if (action === "case-update")
          return json({ detail: updateCase(request, data.value) });
        if (action === "case-note")
          return json({ detail: noteCase(request, data.value) });
        if (action === "case-link")
          return json({ detail: linkCase(request, data.value) });
        return json({ error: "Unknown case action." }, 400);
      }
      if (
        action === "admin-room-inspect" ||
        action === "admin-room-action" ||
        action === "admin-room-messages"
      ) {
        if (!fullAdmin)
          return json(
            { error: "Full administrator authorization required." },
            403,
          );
        if (!allowRequest("community-room-admin:" + actor, 60))
          return json({ error: "Slow down." }, 429);
        if (action === "admin-room-messages")
          return json(
            administrativeRoomMessages(request, data.target, data.value),
          );
        if (action === "admin-room-inspect")
          return json({
            info: roomInfo({ id: actor, platformAdmin: true }, data.target),
          });
        const settings =
          data.value && typeof data.value === "object"
            ? (data.value as Record<string, unknown>)
            : {};
        return json({
          info: manageRoom(
            { id: actor, platformAdmin: true },
            data.target,
            settings.action,
            settings.settings,
          ),
        });
      }
      if (action === "admin-rooms" || action === "admin-audit") {
        if (!fullAdmin)
          return json(
            { error: "Full administrator authorization required." },
            403,
          );
        if (!allowRequest("community-workspace:" + actor, 60))
          return json({ error: "Slow down." }, 429);
        return json(
          action === "admin-rooms"
            ? administrativeRooms(request, data.value)
            : administrativeAudit(request, data.value),
        );
      }
      if (action.startsWith("relationship-")) {
        if (!fullAdmin)
          return json(
            { error: "Full administrator authorization required." },
            403,
          );
        if (!allowRequest("relationship-admin:" + actor, 60))
          return json({ error: "Slow down." }, 429);
        if (action === "relationship-graph")
          return json({ graph: relationshipGraph(request, data.value ?? {}) });
        if (action === "relationship-account")
          return json({ account: relationshipAccount(request, data.target) });
        if (action === "relationship-search")
          return json({ accounts: relationshipSearch(request, data.value) });
        if (action === "relationship-detail")
          return json({ detail: relationshipDetail(request, data.target) });
        if (action === "relationship-create")
          return json({ detail: createRelationship(request, data.value) });
        if (action === "relationship-review")
          return json({ detail: reviewRelationship(request, data.value) });
        return json({ error: "Unknown relationship action." }, 400);
      }
      if (action === "room-inspect")
        return json({
          ...review(true),
          roomInspection: roomInfo(
            { id: actor, platformAdmin: true },
            data.target,
          ),
        });
      if (action === "room-action") {
        const settings =
          data.value && typeof data.value === "object"
            ? (data.value as Record<string, unknown>)
            : {};
        const inspection = manageRoom(
          { id: actor, platformAdmin: true },
          data.target,
          settings.action,
          settings.settings,
        );
        return json({ ...review(true), roomInspection: inspection });
      }
      if (action === "restriction-issue") issueRestriction(actor, data.value);
      else if (action === "restriction-revoke")
        revokeRestriction(actor, data.target, data.value);
      else if (action)
        moderate(action, data.target, data.value, {
          id: actor,
          kind: fullAdmin ? "administrator" : "moderator",
        });
      const canReviewReports =
        fullAdmin ||
        permissions.includes("reports.manage") ||
        permissions.includes("reports.priority");
      const canReviewMessages =
        fullAdmin || permissions.includes("messages.hide");
      const userReviewCapabilities = [
        "users.warn",
        "users.note",
        "users.mute",
        "users.unmute",
        "users.label",
      ] as const;
      const canReviewUsers =
        fullAdmin ||
        userReviewCapabilities.some((permission) =>
          permissions.includes(permission),
        );
      const canReviewRestrictions =
        fullAdmin ||
        permissions.includes("users.mute") ||
        permissions.includes("users.unmute");
      const overview = review(fullAdmin, {
        reports: canReviewReports,
        messages: canReviewMessages,
        notes: fullAdmin || permissions.includes("users.note"),
        users: canReviewUsers,
        restrictions: canReviewRestrictions,
        audit: fullAdmin || permissions.includes("audit.view"),
      });
      if (communityModerator) {
        if (!permissions.includes("audit.view")) overview.audit = [];
        if (!canReviewReports) {
          overview.reports = [];
          overview.reportsNext = null;
          if (overview.totals) overview.totals.openReports = 0;
          overview.playerStats = overview.playerStats?.map((row) => ({
            ...row,
            reports: 0,
          }));
        }
        if (!canReviewMessages) overview.messages = [];
        if (!permissions.includes("users.note")) overview.notes = [];
        if (!canReviewUsers) {
          overview.players = [];
          overview.playerStats = [];
        }
        if (
          !permissions.includes("users.mute") &&
          !permissions.includes("users.unmute")
        )
          overview.restricted = [];
      }
      return json({
        ...overview,
        viewerRole: communityModerator ? "community_moderator" : "admin",
        viewerPermissions: fullAdmin ? ["*"] : permissions,
      });
    }
    if (data.op === "logout") {
      const leaving = authenticatedPlayer(request);
      revokeSession(request);
      if (leaving) disconnectPlayer(leaving.id);
      return json({ ok: true }, 200, {
        "Set-Cookie": `${cookie}=; Path=/api/player-chat; HttpOnly; SameSite=Strict; Max-Age=0${request.headers.get("x-forwarded-proto") === "https" || new URL(request.url).protocol === "https:" ? "; Secure" : ""}`,
      });
    }
    if (data.op === "login") {
      if (!allowRequest("player-chat-login:" + ip, 8))
        return json(
          { error: "Too many login attempts. Try again shortly." },
          429,
        );
      const account = loginAccount(data.username, data.password);
      const secure =
        request.headers.get("x-forwarded-proto") === "https" ||
        new URL(request.url).protocol === "https:";
      return json(
        {
          name: account.name,
          registered: true,
          loginName: savedLoginName(account.id),
        },
        200,
        {
          "Set-Cookie": `${cookie}=${issueSession(account.id)}; Path=/api/player-chat; HttpOnly; SameSite=Strict; Max-Age=31536000${secure ? "; Secure" : ""}`,
        },
      );
    }
    const user = authenticatedPlayer(request);
    if (user && user.ban > Date.now())
      return json({ error: "You are banned from Global Chat." }, 403);
    if (data.op === "media-preferences") {
      if (data.action === "get" && !user) return json({ authenticated: false });
      if (!user || user.ban > Date.now())
        return json(
          { error: "Sign in to sync entertainment preferences." },
          401,
        );
      if (!allowRequest(`media-preferences:${user.id}`, 60))
        return json({ error: "Slow down." }, 429);
      if (data.action === "get")
        return json({
          authenticated: true,
          preferences: readEntertainmentPreferences(user.id),
        });
      if (data.action === "save") {
        if (!allowRequest(`media-preferences-write:${user.id}`, 30))
          return json({ error: "Slow down." }, 429);
        if (!validEntertainmentPreferences(data.preferences))
          return json({ error: "Invalid entertainment preferences." }, 400);
        saveEntertainmentPreferences(user.id, data.preferences);
        return json({ saved: true });
      }
      return json({ error: "Unknown entertainment preference action." }, 400);
    }
    if (data.op === "session") {
      if (data.version !== agreementVersion)
        return json({ error: "Accept the player agreement to use chat." }, 403);
      if (!user && !allowRequest("player-chat-signup:" + ip, 18))
        return json(
          { error: "Too many sessions. Try again in a minute." },
          429,
        );
      const active = session(user?.id ?? migrateGuest(request)?.id ?? "");
      assertCommunityAction(active, "access", "*");
      const secure =
        request.headers.get("x-forwarded-proto") === "https" ||
        new URL(request.url).protocol === "https:";
      return json(
        {
          name: active.name,
          registered: Boolean(active.isRegistered),
          loginName: active.isRegistered ? savedLoginName(active.id) : null,
          legacyExpired:
            !user &&
            /(?:^|;\s*)player-chat-id=[a-f0-9-]{36}(?:;|$)/.test(
              request.headers.get("cookie") ?? "",
            ),
        },
        200,
        {
          "Set-Cookie": `${cookie}=${user ? sessionToken(request) : issueSession(active.id)}; Path=/api/player-chat; HttpOnly; SameSite=Strict; Max-Age=15552000${secure ? "; Secure" : ""}`,
        },
      );
    }
    if (data.op === "register") {
      if (!user)
        return json(
          { error: "Reconnect to Global Chat before creating an account." },
          403,
        );
      if (!allowRequest("player-chat-register:" + ip, 4))
        return json(
          { error: "Too many account creation attempts. Try again later." },
          429,
        );
      assertCommunityAction(user, "access", "*");
      const account = registerAccount(user.id, data.username, data.password);
      return json({
        name: account.name,
        registered: true,
        loginName: savedLoginName(account.id),
      });
    }
    if (!user) return json({ error: "Reconnect to Global Chat." }, 403);
    assertCommunityAction(
      user,
      "access",
      typeof data.room === "string" ? data.room : data.op === "send" ? "" : "*",
    );
    if (!allowRequest("player-chat:" + user.id, 60))
      return json({ error: "Slow down. Try again in a minute." }, 429);
    if (data.op === "send") post(user, data.text, data.nonce);
    else if (data.op === "room-create") {
      if (!allowRequest("player-chat-room-create:" + user.id, 3))
        return json(
          { error: "Too many room creations. Try again shortly." },
          429,
        );
      return json({ room: createRoom(user, data.name, data.settings) });
    } else if (data.op === "room-join")
      return json({ room: joinRoom(user, data.room) });
    else if (data.op === "room-leave") {
      leaveRoom(user, data.room);
      return json({ ok: true });
    } else if (data.op === "room-preference") {
      roomPreference(user, data.room, data.settings);
      return json({ ok: true });
    } else if (data.op === "room-invite") {
      if (!allowRequest("player-chat-room-invite:" + user.id, 8))
        return json({ error: "Too many invitations. Try again shortly." }, 429);
      return json({ invite: createInvite(user, data.room, data.settings) });
    } else if (data.op === "room-accept")
      return json({ room: acceptInvite(user, data.token) });
    else if (data.op === "room-manage")
      return json({
        info: manageRoom(
          { ...user, platformAdmin: isAdmin(request) },
          data.room,
          data.action,
          data.settings,
        ),
      });
    else if (data.op === "room-report") {
      if (!allowRequest("player-chat-report:" + user.id, 4))
        return json({ error: "Too many reports." }, 429);
      const created = reportRoomMessage(user, data.room, data.id, data.reason);
      return json({ ok: true, duplicate: !created });
    } else if (data.op === "room-send")
      postRoomMessage(user, data.room, data.text, data.nonce);
    else if (data.op === "name") {
      if (!allowRequest("player-chat-name:" + user.id, 5))
        return json({ error: "Too many name changes." }, 429);
      return json({ name: rename(user, data.name) });
    } else if (data.op === "report") {
      if (!allowRequest("player-chat-report:" + user.id, 4))
        return json({ error: "Too many reports." }, 429);
      const created = report(user, Number(data.id), data.reason);
      return json({ ok: true, duplicate: !created });
    } else if (data.op === "online") return json({ online: connected() });
    else return json({ error: "Unknown chat action." }, 400);
    return json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (error instanceof SyntaxError)
      return json({ error: "Invalid request." }, 400);
    if (/SQLite|SQLITE|database|constraint|column/i.test(message))
      return json({ error: "Chat storage is unavailable." }, 503);
    return json({ error: message || "Unable to complete the request." }, 400);
  }
}
