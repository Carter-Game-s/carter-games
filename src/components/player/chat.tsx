"use client";
import dynamic from "next/dynamic";
const WarningHistory = dynamic(() => import("./warning-history"), {
  loading: () => <p role="status">Loading warning history…</p>,
});
import { reconcileRoomMessages } from "@/lib/player-chat/message-reconciliation";
import { RoomTools } from "./room-tools";
import { RoomDirectory } from "./room-directory";
import type { PublicRoom, RoomVisibility } from "@/lib/player-chat/room-types";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  Copy,
  Flag,
  MessageCircle,
  Reply,
  Search,
  Send,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  agreementVersion,
  type PlayerMessage,
  type RoomControls,
} from "@/lib/player-chat/rules";
import {
  applicableRestrictions,
  type CommunityState,
} from "@/lib/player-chat/policy-types";
import { RulesDialog } from "./agreement";
import styles from "./player.module.css";

const endpoint = "/api/player-chat";
const roomLabel = (visibility?: string) =>
  visibility === "invite"
    ? "invite-only"
    : visibility === "private"
      ? "private"
      : "public";
const time = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
async function act(
  op: string,
  fields: Record<string, unknown> = {},
  signal?: AbortSignal,
) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...fields }),
    signal,
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Chat request failed.");
  return body;
}

export function GlobalChat({
  initialOpen = false,
}: { initialOpen?: boolean } = {}) {
  const [menu, setMenu] = useState(false);
  const [pending, setPending] = useState(0);
  const composer = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(initialOpen);
  const [messages, setMessages] = useState<PlayerMessage[]>([]);
  const messagesRef = useRef<PlayerMessage[]>([]);
  const historyRevision = useRef(0);
  const hiddenRoomMessages = useRef(new Set<number>());
  const [bulkSelecting, setBulkSelecting] = useState(false);
  const [bulkIds, setBulkIds] = useState<number[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const [online, setOnline] = useState(0);
  const [unread, setUnread] = useState(0);
  const [room, setRoom] = useState<RoomControls>({
    locked: false,
    slow: 0,
    pinned: null,
  });
  const [policy, setPolicy] = useState<CommunityState>({
    restrictions: [],
    asOf: 0,
  });
  const [roomSync, setRoomSync] = useState(0);
  const activeRoomRef = useRef("");
  const [warning, setWarning] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [registered, setRegistered] = useState(false);
  const [loginName, setLoginName] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [warningHistoryVersion, setWarningHistoryVersion] = useState(0);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountMode, setAccountMode] = useState<"register" | "login">(
    "register",
  );
  const [accountUsername, setAccountUsername] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [accountBusy, setAccountBusy] = useState(false);
  const [state, setState] = useState("Connecting…");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState("");
  const connection = useRef("");
  const needsMainHistory = useRef(false);
  const readAt = useRef(new Map<string, number>());
  const [privateRooms, setPrivateRooms] = useState(false);
  const [roomCapabilities, setRoomCapabilities] = useState<string[]>([]);
  const [roomPinned, setRoomPinned] = useState<PlayerMessage | null>(null);
  const [userId, setUserId] = useState("");
  const [newVisibility, setNewVisibility] = useState<RoomVisibility>("public");
  const [inviteCode, setInviteCode] = useState(() =>
    typeof window === "undefined"
      ? ""
      : (new URLSearchParams(window.location.hash.slice(1)).get("roomInvite") ??
        ""),
  );
  const [rooms, setRooms] = useState<PublicRoom[]>([]);
  const [activeRoom, setActiveRoom] = useState("");
  const [newRoom, setNewRoom] = useState("");
  const pendingSend = useRef<{
    text: string;
    nonce: string;
    room: string;
  } | null>(null);
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [reporting, setReporting] = useState(false);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [older, setOlder] = useState(true);
  const [retry, setRetry] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const showing = useRef(initialOpen);
  const latest = useRef(0);
  const hiddenThrough = useRef(0);
  const follow = useRef(true);
  const restore = useRef<{ height: number; top: number } | null>(null);
  const currentRoom = rooms.find((item) => item.id === activeRoom);

  useEffect(() => {
    const url = new URL(window.location.href);
    const fragment = new URLSearchParams(url.hash.slice(1));
    if (fragment.has("roomInvite")) {
      fragment.delete("roomInvite");
      url.hash = fragment.toString();
      window.history.replaceState(window.history.state, "", url.toString());
    }
  }, []);
  useEffect(() => {
    activeRoomRef.current = activeRoom;
  }, [activeRoom]);
  const restrictions = applicableRestrictions(policy, activeRoom);
  const paused =
    restrictions.some(
      (r) =>
        ["pause", "mute", "ban"].includes(r.kind) ||
        (r.kind === "guest" && !registered),
    ) ||
    (!activeRoom && room.locked);

  async function loadRooms(): Promise<PublicRoom[]> {
    const response = await fetch(endpoint + "?rooms=1", { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Could not load rooms.");
    const available = Array.isArray(body.rooms)
      ? (body.rooms as PublicRoom[])
      : [];
    setRooms(available);
    setPrivateRooms(Boolean(body.privateRoomsEnabled));
    return available;
  }

  useEffect(() => {
    const controller = new AbortController();
    let stream: EventSource | undefined;
    let timer: ReturnType<typeof setTimeout>;
    async function connect() {
      try {
        const { name, registered, legacyExpired, loginName } = await act(
          "session",
          { version: agreementVersion },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setName(name);
        setRegistered(Boolean(registered));
        setLoginName(typeof loginName === "string" ? loginName : "");
        if (legacyExpired)
          setNote(
            "An older guest session expired during a security update. Saved accounts can sign in to restore access.",
          );
        stream = new EventSource(endpoint + "?protocol=rooms-v2&batch=1");
        stream.onopen = () => setState("Connected");
        stream.onerror = () => setState("Reconnecting…");
        stream.addEventListener("snapshot", ({ data }) => {
          // Responses started before a reconnect may contain messages removed
          // while the stream was disconnected.
          historyRevision.current++;
          const snapshot = JSON.parse(data) as {
            connection?: string;
            user?: string;
            room: RoomControls;
            policy?: CommunityState;
            warning: string | null;
            name: string;
            messages: PlayerMessage[];
            online: number;
          };
          if (latest.current && !showing.current) {
            const missed = snapshot.messages.filter(
              (item) => item.id > latest.current,
            ).length;
            setUnread((n) => n + missed);
          }
          latest.current = Math.max(
            latest.current,
            snapshot.messages.at(-1)?.id ?? 0,
          );
          connection.current = snapshot.connection ?? "";
          setUserId(snapshot.user ?? "");
          setName(snapshot.name);
          setRoom(snapshot.room);
          if (snapshot.policy) setPolicy(snapshot.policy);
          if (activeRoomRef.current) setRoomSync((n) => n + 1);
          setWarning(snapshot.warning);
          setOnline(snapshot.online);
          if (!activeRoomRef.current) {
            setMessages(
              snapshot.messages.filter(
                (item) => item.id > hiddenThrough.current,
              ),
            );
            setOlder(
              snapshot.messages.length >= 35 && hiddenThrough.current === 0,
            );
          }
        });
        stream.addEventListener("online", ({ data }) =>
          setOnline(JSON.parse(data)),
        );
        stream.addEventListener("name", ({ data }) =>
          setName(JSON.parse(data)),
        );
        stream.addEventListener("account", ({ data }) => {
          const account = JSON.parse(data) as {
            registered: boolean;
            loginName?: string;
          };
          setRegistered(Boolean(account.registered));
          setLoginName(account.loginName ?? "");
        });
        stream.addEventListener("renamed", ({ data }) => {
          const change = JSON.parse(data) as { from: string; to: string };
          if (showing.current) setNote(`${change.from} is now ${change.to}.`);
        });
        stream.addEventListener("message", ({ data }) => {
          const item = JSON.parse(data) as PlayerMessage;
          if (item.id <= latest.current) return;
          latest.current = item.id;
          if (!activeRoomRef.current)
            setMessages((items) => [...items, item].slice(-220));
          if (!showing.current) setUnread((n) => n + 1);
          else if (!activeRoomRef.current && !follow.current)
            setPending((n) => n + 1);
        });
        stream.addEventListener("site-status", ({ data }) =>
          window.dispatchEvent(
            new CustomEvent("player-site-status", { detail: JSON.parse(data) }),
          ),
        );
        stream.addEventListener("room", ({ data }) =>
          setRoom(JSON.parse(data)),
        );
        stream.addEventListener("community-policy", ({ data }) =>
          setPolicy(JSON.parse(data)),
        );
        stream.addEventListener("room-message", ({ data }) => {
          const update = JSON.parse(data) as {
            room: string;
            message: PlayerMessage;
          };
          if (update.room !== activeRoomRef.current) return;
          setMessages((items) =>
            items.some((item) => item.id === update.message.id)
              ? items
              : [...items, update.message].slice(-220),
          );
          if (!showing.current) setUnread((n) => n + 1);
          else if (!follow.current) setPending((n) => n + 1);
        });
        const removeRoomMessages = (room: string, ids: number[]) => {
          if (room !== activeRoomRef.current) return;
          historyRevision.current++;
          for (const id of ids) hiddenRoomMessages.current.add(id);
          while (hiddenRoomMessages.current.size > 440)
            hiddenRoomMessages.current.delete(
              hiddenRoomMessages.current.values().next().value!,
            );
          setMessages((items) =>
            items.filter((item) => !hiddenRoomMessages.current.has(item.id)),
          );
          setBulkIds((items) => items.filter((id) => !ids.includes(id)));
          setRoomPinned((item) =>
            item && ids.includes(item.id) ? null : item,
          );
        };
        stream.addEventListener("room-message-deleted", ({ data }) => {
          const update = JSON.parse(data) as { room: string; message: number };
          removeRoomMessages(update.room, [update.message]);
        });
        stream.addEventListener("room-messages-deleted", ({ data }) => {
          const update = JSON.parse(data) as {
            room: string;
            messages: number[];
          };
          removeRoomMessages(update.room, update.messages);
        });
        stream.addEventListener("room-updated", () => {
          setRoomSync((n) => n + 1);
        });
        stream.addEventListener("room-activity", ({ data }) => {
          const update = JSON.parse(data) as { room: string };
          setRooms((items) =>
            items.map((item) =>
              item.id === update.room
                ? { ...item, unread: (item.unread ?? 0) + 1 }
                : item,
            ),
          );
        });
        stream.addEventListener("room-access-changed", ({ data }) => {
          const update = JSON.parse(data) as { room: string };
          if (update.room === activeRoomRef.current) {
            needsMainHistory.current = true;
            activeRoomRef.current = "";
            messagesRef.current = [];
            hiddenRoomMessages.current.clear();
            setBulkSelecting(false);
            setBulkIds([]);
            setRoomCapabilities([]);
            setRoomPinned(null);
            setActiveRoom("");
            setMessages([]);
            setError(
              "Room access changed. Rejoin if you still have permission.",
            );
          }
          void loadRooms().catch(() => {});
        });
        stream.addEventListener("warning", ({ data }) => {
          setWarning(JSON.parse(data));
          setWarningHistoryVersion((value) => value + 1);
        });
        stream.addEventListener("purged", ({ data }) => {
          if (activeRoomRef.current) return;
          historyRevision.current++;
          const removed = new Set<number>(JSON.parse(data));
          setMessages((items) => items.filter((item) => !removed.has(item.id)));
        });
        stream.addEventListener("room-cleared", ({ data }) => {
          if (activeRoomRef.current === JSON.parse(data)) {
            historyRevision.current++;
            setMessages([]);
            setOlder(false);
            setNote("A moderator cleared this room's message history.");
          }
        });
        stream.addEventListener("room-deleted", ({ data }) => {
          if (activeRoomRef.current === JSON.parse(data)) {
            needsMainHistory.current = true;
            activeRoomRef.current = "";
            messagesRef.current = [];
            hiddenRoomMessages.current.clear();
            setBulkSelecting(false);
            setBulkIds([]);
            setRoomCapabilities([]);
            setRoomPinned(null);
            setActiveRoom("");
            setMessages([]);
            setOlder(true);
            setNote(
              "A moderator removed this room. You are back in Global Chat.",
            );
            void loadRooms().catch((error) =>
              setError((error as Error).message),
            );
          }
        });
        stream.addEventListener("restored", ({ data }) => {
          if (activeRoomRef.current) return;
          const item = JSON.parse(data) as PlayerMessage;
          if (item.id <= hiddenThrough.current) return;
          setMessages((items) =>
            items.some((m) => m.id === item.id)
              ? items
              : [...items, item].sort((a, b) => a.id - b.id).slice(-220),
          );
        });
        stream.addEventListener("deleted", ({ data }) => {
          if (!activeRoomRef.current)
            setMessages((items) =>
              items.filter((item) => item.id !== Number(data)),
            );
        });
        stream.addEventListener("banned", () => {
          stream?.close();
          setState("Disconnected");
          setError("You are banned from Global Chat.");
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        const text = (error as Error).message;
        setState("Disconnected");
        setError(text);
        if (!text.includes("banned"))
          timer = setTimeout(() => setRetry((n) => n + 1), 15000);
      }
    }
    const offline = () => {
      controller.abort();
      stream?.close();
      clearTimeout(timer);
      setState("Disconnected");
    };
    const online = () => {
      setState("Reconnecting…");
      setError("");
      setRetry((n) => n + 1);
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    if (navigator.onLine) void connect();
    else offline();
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      controller.abort();
      stream?.close();
      clearTimeout(timer);
    };
  }, [retry]);

  useEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const resize = () => {
      panel.current?.style.setProperty(
        "--chat-viewport",
        `${viewport?.height ?? window.innerHeight}px`,
      );
      panel.current?.style.setProperty(
        "--chat-offset",
        `${Math.max(0, window.innerHeight - (viewport?.height ?? window.innerHeight) - (viewport?.offsetTop ?? 0))}px`,
      );
    };
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    close.current?.focus();
    return () => {
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !name) return;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const revision = historyRevision.current;
        if (!activeRoom && !needsMainHistory.current) return;
        const known = activeRoom
          ? messagesRef.current.map((item) => item.id)
          : [];
        const url = activeRoom
          ? `${endpoint}?room=${encodeURIComponent(activeRoom)}&connection=${encodeURIComponent(connection.current)}&known=${known.join(",")}`
          : `${endpoint}?before=${Number.MAX_SAFE_INTEGER}&connection=${encodeURIComponent(connection.current)}`;
        const response = await fetch(url, {
          signal: controller.signal,
          cache: "no-store",
        });
        const body = await response.json();
        if (!response.ok)
          throw new Error(body.error || "Could not refresh chat.");
        if (
          controller.signal.aborted ||
          activeRoomRef.current !== activeRoom ||
          revision !== historyRevision.current
        )
          return;
        setMessages((items) =>
          activeRoom
            ? reconcileRoomMessages(
                items,
                body.messages,
                known,
                Array.isArray(body.visibleKnown) ? body.visibleKnown : known,
                hiddenRoomMessages.current,
              )
            : [
                ...new Map(
                  [...items, ...(body.messages as PlayerMessage[])].map(
                    (item) => [item.id, item],
                  ),
                ).values(),
              ]
                .sort((a, b) => a.id - b.id)
                .slice(-220),
        );
        if (!activeRoom) needsMainHistory.current = false;
        setOlder((body.messages as PlayerMessage[]).length >= 35);
        setRoomCapabilities(
          Array.isArray(body.permissions) ? body.permissions : [],
        );
        setRoomPinned(body.pinned ?? null);
      } catch (error) {
        if (!controller.signal.aborted) setError((error as Error).message);
      }
    };
    void loadRooms().catch((error) => setError((error as Error).message));
    void refresh();
    return () => {
      controller.abort();
    };
  }, [open, activeRoom, roomSync, name]);

  useEffect(() => {
    const cursor = messages.at(-1)?.id;
    if (
      !open ||
      !activeRoom ||
      !currentRoom?.memberRole ||
      !cursor ||
      !follow.current ||
      document.visibilityState !== "visible"
    )
      return;
    const timer = setTimeout(
      () => {
        readAt.current.set(activeRoom, Date.now());
        void act("room-preference", {
          room: activeRoom,
          settings: { read: true, cursor },
        })
          .then(() =>
            setRooms((items) =>
              items.map((room) =>
                room.id === activeRoom ? { ...room, unread: 0 } : room,
              ),
            ),
          )
          .catch(() => {});
      },
      Math.max(
        300,
        10000 - (Date.now() - (readAt.current.get(activeRoom) ?? 0)),
      ),
    );
    return () => clearTimeout(timer);
  }, [open, activeRoom, currentRoom?.memberRole, messages]);

  useEffect(() => {
    const element = list.current;
    if (!element || !open) return;
    if (restore.current) {
      element.scrollTop =
        restore.current.top + element.scrollHeight - restore.current.height;
      restore.current = null;
    } else if (follow.current) element.scrollTop = element.scrollHeight;
  }, [messages, open]);

  function toggle(next: boolean) {
    showing.current = next;
    if (!next) setMenu(false);
    if (next) setPending(0);
    setOpen(next);
    if (next) {
      setUnread(0);
      follow.current = true;
    } else trigger.current?.focus();
  }

  function selectRoom(id: string) {
    needsMainHistory.current = !id;
    activeRoomRef.current = id;
    messagesRef.current = [];
    hiddenRoomMessages.current.clear();
    setBulkSelecting(false);
    setBulkIds([]);
    setActiveRoom(id);
    setRoomCapabilities([]);
    setRoomPinned(null);
    setMessages([]);
    setOlder(true);
    setPending(0);
    follow.current = true;
    setError("");
    const chosen = rooms.find((item) => item.id === id);
    setNote(
      chosen
        ? `Joined ${roomLabel(chosen.visibility)} room “${chosen.name}”.`
        : "Returned to Global Chat.",
    );
  }

  async function more() {
    const item = messages[0];
    if (!item || !list.current || busy) return;
    setBusy(true);
    const revision = historyRevision.current;
    try {
      const url = activeRoom
        ? `${endpoint}?room=${encodeURIComponent(activeRoom)}&before=${item.id}`
        : endpoint + "?before=" + item.id;
      const response = await fetch(url);
      if (!response.ok) throw new Error("Could not load older messages.");
      const { messages: page } = (await response.json()) as {
        messages: PlayerMessage[];
      };
      if (
        !list.current ||
        activeRoomRef.current !== activeRoom ||
        revision !== historyRevision.current
      )
        return;
      restore.current = {
        height: list.current.scrollHeight,
        top: list.current.scrollTop,
      };
      setMessages((current) =>
        [
          ...page.filter(
            (m) =>
              m.id < (current[0]?.id ?? 0) &&
              (!activeRoom || !hiddenRoomMessages.current.has(m.id)),
          ),
          ...current,
        ].slice(-220),
      );
      setOlder(page.length === 35 && messages.length + page.length < 220);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setError("");
    setNote("");
    setBusy(true);
    try {
      if (text.startsWith("/")) {
        const match = text.match(/^\/(\S+)(?:\s+([\s\S]*))?$/);
        const command = match?.[1].toLowerCase() || "";
        const value = match?.[2]?.trim() || "";
        switch (command) {
          case "username": {
            if (!value)
              throw new Error("Use /username NAME or /username reset.");
            const updated = await act("name", { name: value });
            setName(updated.name);
            setNote("Your display name is " + updated.name + ".");
            break;
          }
          case "help":
            setNote(
              "/username NAME · /online · /clear · /rules · /report · /rooms · /create NAME · /join NAME · /room · /roll [sides] · /flip · /me ACTION",
            );
            break;
          case "online":
            setNote((await act("online")).online + " connected players.");
            break;
          case "clear":
            hiddenThrough.current = latest.current;
            setMessages([]);
            setOlder(false);
            setNote("Local view cleared.");
            break;
          case "rules":
            setRules(true);
            break;
          case "report":
            setReporting(true);
            setSelected(null);
            break;
          case "rooms": {
            const available = await loadRooms();
            setNote(
              available.length
                ? `Available rooms: ${available.map((item) => item.name).join(", ")}`
                : "No available rooms yet. Create one with /create NAME.",
            );
            break;
          }
          case "create": {
            if (!value) throw new Error("Use /create ROOM NAME.");
            const created = await act("room-create", { name: value });
            await loadRooms();
            setActiveRoom(created.room.id);
            setMessages([]);
            setOlder(false);
            setNote(`Created and joined public room “${created.room.name}”.`);
            break;
          }
          case "join": {
            if (!value) throw new Error("Use /join ROOM NAME.");
            const response = await fetch(endpoint + "?rooms=1", {
              cache: "no-store",
            });
            const data = await response.json();
            if (!response.ok)
              throw new Error(data.error || "Could not load rooms.");
            const availableRooms = data.rooms as PublicRoom[];
            setRooms(availableRooms);
            const chosen = availableRooms.find(
              (item) =>
                item.id.toLowerCase() === value.toLowerCase() ||
                item.name.toLowerCase() === value.toLowerCase(),
            );
            if (!chosen)
              throw new Error(
                "Room not found. Use /rooms to see available rooms.",
              );
            selectRoom(chosen.id);
            break;
          }
          case "room":
            setNote(
              activeRoom
                ? `You are in ${roomLabel(currentRoom?.visibility)} room “${currentRoom?.name || activeRoom}”.`
                : "You are in Global Chat.",
            );
            break;
          case "roll": {
            const sides = value ? Number(value) : 6;
            if (!Number.isSafeInteger(sides) || sides < 2 || sides > 1000)
              throw new Error("Use /roll or /roll SIDES (2–1000).");
            const result =
              (crypto.getRandomValues(new Uint32Array(1))[0] % sides) + 1;
            setNote(`${name} rolled ${result} (d${sides}).`);
            break;
          }
          case "flip":
            setNote(
              `${name} flipped a coin: ${crypto.getRandomValues(new Uint32Array(1))[0] % 2 ? "heads" : "tails"}.`,
            );
            break;
          case "me":
            if (!value) throw new Error("Use /me ACTION.");
            await act(activeRoom ? "room-send" : "send", {
              text: `* ${name} ${value} *`,
              nonce: crypto.randomUUID(),
              ...(activeRoom ? { room: activeRoom } : {}),
            });
            break;
          default:
            throw new Error("Unknown command. Use /help.");
        }
      } else {
        if (
          pendingSend.current?.text !== text ||
          pendingSend.current?.room !== activeRoom
        )
          pendingSend.current = {
            text,
            nonce: crypto.randomUUID(),
            room: activeRoom,
          };
        await act(activeRoom ? "room-send" : "send", pendingSend.current);
        pendingSend.current = null;
      }
      setDraft((current) => (current === draft ? "" : current));
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createRoom(event: FormEvent) {
    event.preventDefault();
    if (!newRoom.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await act("room-create", {
        name: newRoom,
        settings: { visibility: newVisibility },
      });
      await loadRooms();
      setActiveRoom(result.room.id);
      setMessages([]);
      setOlder(false);
      setNewRoom("");
      setNote(
        `Created and joined ${roomLabel(result.room.visibility)} room “${result.room.name}”.`,
      );
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copyMessage(item: PlayerMessage) {
    try {
      await navigator.clipboard.writeText(`${item.name}: ${item.text}`);
      setNote("Message copied.");
    } catch {
      setError("Clipboard access is unavailable in this browser.");
    }
  }

  function replyTo(item: PlayerMessage) {
    const quote = `> ${item.name}: ${item.text.slice(0, 180)}\n`;
    setDraft((current) => (current ? `${quote}${current}` : quote));
    composer.current?.focus();
  }

  async function submitAccount(event: FormEvent) {
    event.preventDefault();
    if (accountBusy) return;
    setAccountBusy(true);
    setError("");
    try {
      if (accountMode === "register") {
        const result = await act("register", {
          username: accountUsername.trim(),
          password: accountPassword,
        });
        setName(result.name);
        setRegistered(true);
        setLoginName(result.loginName || accountUsername.trim());
        window.dispatchEvent(new Event("carter-account-changed"));
        setNote("Account created. Your username is now saved to this account.");
      } else {
        await act("login", {
          username: accountUsername.trim(),
          password: accountPassword,
        });
        window.location.reload();
        return;
      }
      setAccountPassword("");
      setAccountOpen(false);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setAccountBusy(false);
    }
  }

  async function logoutAccount() {
    if (accountBusy) return;
    setAccountBusy(true);
    setHistoryOpen(false);
    try {
      await act("logout");
      window.location.reload();
    } catch (error) {
      setError((error as Error).message);
      setAccountBusy(false);
    }
  }

  async function submitReport() {
    if (!selected || !reason.trim())
      return setError("Choose a message and enter a reason.");
    try {
      const result = await act(activeRoom ? "room-report" : "report", {
        id: selected,
        reason,
        ...(activeRoom ? { room: activeRoom } : {}),
      });
      setReporting(false);
      setReason("");
      setError("");
      setNote(
        result.duplicate
          ? "You already reported this message. Moderators have the existing report."
          : "Report sent to moderators.",
      );
    } catch (error) {
      setError((error as Error).message);
    }
  }

  return (
    <>
      <button
        ref={trigger}
        className={styles.launch}
        aria-label={unread ? `Global Chat, ${unread} unread` : "Global Chat"}
        aria-expanded={open}
        aria-controls="global-chat-panel"
        onClick={() => toggle(!open)}
      >
        <MessageCircle aria-hidden="true" size={23} />
        {unread > 0 && <span>{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <section
          id="global-chat-panel"
          ref={panel}
          aria-label="Global Chat"
          className={styles.chat}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !rules) toggle(false);
          }}
        >
          <header className={styles.chatHeader}>
            <div className={styles.chatIdentity}>
              <span className={styles.chatMark}>
                <MessageCircle size={18} aria-hidden="true" />
              </span>
              <div>
                <h2>{currentRoom ? currentRoom.name : "Global Chat"}</h2>
                <p>
                  {state} · {online} connected{" "}
                  {online === 1 ? "player" : "players"}
                </p>
              </div>
            </div>
            <div className={styles.chatTools}>
              <button
                type="button"
                aria-label="Chat options"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                <SlidersHorizontal size={17} />
              </button>
              <button
                ref={close}
                onClick={() => toggle(false)}
                aria-label="Close Global Chat"
              >
                <X size={20} />
              </button>
            </div>
          </header>
          {menu && (
            <div className={styles.options} aria-label="Chat options">
              <button
                onClick={() => {
                  setDraft("/username ");
                  setMenu(false);
                  composer.current?.focus();
                }}
              >
                Change name
              </button>
              <button
                onClick={() => {
                  setAccountOpen((value) => !value);
                  setMenu(false);
                }}
              >
                Account {registered ? "· saved" : "· guest"}
              </button>
              <button
                onClick={() => {
                  setHistoryOpen((value) => !value);
                  setMenu(false);
                }}
              >
                Warning history
              </button>
              <button
                onClick={() => {
                  setRules(true);
                  setMenu(false);
                }}
              >
                Player rules
              </button>
              <button
                onClick={() => {
                  setReporting(true);
                  setSelected(null);
                  setMenu(false);
                }}
              >
                Report a message
              </button>
            </div>
          )}
          {historyOpen && (
            <div className={styles.historySlot}>
              <button type="button" onClick={() => setHistoryOpen(false)}>
                Close warning history
              </button>
              <WarningHistory key={userId} version={warningHistoryVersion} />
            </div>
          )}
          {accountOpen && (
            <section
              className={styles.accountPanel}
              aria-label="Player account"
            >
              {registered ? (
                <>
                  <strong>Saved account</strong>
                  <p>
                    Signed in as <b>{name}</b>. Your name and chat history stay
                    linked to this account. Changing your display name does not
                    change your sign-in username.
                  </p>
                  {loginName && (
                    <p>
                      Sign-in username: <b>{loginName}</b>
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={accountBusy}
                    onClick={() => void logoutAccount()}
                  >
                    Log out
                  </button>
                </>
              ) : (
                <>
                  <strong>
                    {accountMode === "register" ? "Save this name" : "Log in"}
                  </strong>
                  <p>
                    {accountMode === "register"
                      ? "Create an account to keep your username and chat identity across devices. Guest chat still works without an account."
                      : "Log in to restore your saved username and chat identity."}
                  </p>
                  <form onSubmit={submitAccount}>
                    <label>
                      Username
                      <input
                        autoComplete="username"
                        minLength={3}
                        maxLength={20}
                        required
                        value={accountUsername}
                        onChange={(event) =>
                          setAccountUsername(event.target.value)
                        }
                      />
                    </label>
                    <label>
                      Password
                      <input
                        type="password"
                        autoComplete={
                          accountMode === "register"
                            ? "new-password"
                            : "current-password"
                        }
                        minLength={10}
                        maxLength={128}
                        required
                        value={accountPassword}
                        onChange={(event) =>
                          setAccountPassword(event.target.value)
                        }
                      />
                    </label>
                    <button
                      className="primary"
                      disabled={
                        accountBusy ||
                        !accountUsername.trim() ||
                        accountPassword.length < 10
                      }
                    >
                      {accountMode === "register" ? "Create account" : "Log in"}
                    </button>
                  </form>
                  <button
                    type="button"
                    disabled={accountBusy}
                    onClick={() =>
                      setAccountMode((mode) =>
                        mode === "register" ? "login" : "register",
                      )
                    }
                  >
                    {accountMode === "register"
                      ? "Already have an account? Log in"
                      : "Need an account? Create one"}
                  </button>
                </>
              )}
            </section>
          )}
          {(paused ||
            (!activeRoom && (room.slow > 0 || room.pinned)) ||
            warning) && (
            <aside className={styles.roomNotice} aria-label="Chat notices">
              {paused && <p role="status">Posting is paused by moderators.</p>}
              {restrictions.map((r) => (
                <p key={r.id} role="status">
                  <strong>
                    {r.kind === "pause"
                      ? "Chat paused"
                      : "Community restriction"}
                  </strong>{" "}
                  · {r.reason}
                  {r.expires && (
                    <> · Until {new Date(r.expires).toLocaleString("en-US")}</>
                  )}
                </p>
              ))}
              {!activeRoom && !room.locked && room.slow > 0 && (
                <p>Slow mode · {room.slow}s between messages</p>
              )}
              {!activeRoom && room.pinned && (
                <p>
                  <strong>Pinned · {room.pinned.name}</strong>{" "}
                  {room.pinned.text}
                </p>
              )}
              {warning && (
                <p role="status">
                  <strong>Moderator warning</strong> {warning}
                </p>
              )}
            </aside>
          )}
          <div className={styles.communityControls}>
            <RoomDirectory
              rooms={rooms}
              userId={userId}
              active={activeRoom}
              choose={selectRoom}
            />
            <div className={styles.roomPicker}>
              <label>
                Chat room{" "}
                <select
                  aria-label="Chat room"
                  value={activeRoom}
                  onChange={(event) => selectRoom(event.target.value)}
                >
                  <option value="">Global Chat</option>
                  {rooms.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.count})
                    </option>
                  ))}
                </select>
              </label>
              <form onSubmit={createRoom}>
                <input
                  aria-label="New room name"
                  placeholder="Create a room"
                  maxLength={24}
                  value={newRoom}
                  onChange={(event) => setNewRoom(event.target.value)}
                />
                <select
                  aria-label="New room visibility"
                  value={newVisibility}
                  onChange={(e) =>
                    setNewVisibility(e.target.value as RoomVisibility)
                  }
                >
                  <option value="public">Public</option>
                  {privateRooms && (
                    <>
                      <option value="private">Private</option>
                      <option value="invite">Invite-only</option>
                    </>
                  )}
                </select>
                <button disabled={busy || !newRoom.trim()}>Create</button>
              </form>
            </div>
            <details className={styles.roomTools} name="community-tools">
              <summary>Join with an invitation</summary>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setError("");
                  try {
                    const result = await act("room-accept", {
                      token: (() => {
                        const value = inviteCode.trim();
                        if (/^[a-f0-9]{64}$/.test(value)) return value;
                        const url = new URL(value);
                        if (url.origin !== window.location.origin)
                          throw new Error(
                            "Use an invitation link for this website.",
                          );
                        return (
                          new URLSearchParams(url.hash.slice(1)).get(
                            "roomInvite",
                          ) ?? ""
                        );
                      })(),
                    });
                    await loadRooms();
                    selectRoom(result.room.id);
                    setInviteCode("");
                  } catch (error) {
                    setError((error as Error).message);
                  }
                }}
              >
                <label>
                  Invitation code or link
                  <input
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    maxLength={2048}
                    autoComplete="off"
                  />
                </label>
                <button disabled={!inviteCode.trim()}>Accept invitation</button>
              </form>
            </details>
            {currentRoom && (
              <RoomTools
                key={currentRoom.id}
                room={currentRoom}
                userId={userId}
                version={roomSync}
                request={act}
                changed={() => setRoomSync((n) => n + 1)}
                left={() => selectRoom("")}
              />
            )}
            {activeRoom && roomPinned && (
              <p className={styles.roomNotice}>
                <strong>Pinned · {roomPinned.name}</strong> {roomPinned.text}
              </p>
            )}
          </div>
          <div className={styles.messageSearch}>
            <Search size={15} aria-hidden="true" />
            <input
              aria-label="Search loaded messages"
              placeholder="Search messages…"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
            {filter && (
              <button type="button" onClick={() => setFilter("")}>
                Clear
              </button>
            )}
          </div>
          {activeRoom && roomCapabilities.includes("delete-messages") && (
            <div
              className={`${styles.messageSearch} ${styles.bulkRoomActions}`}
              role="group"
              aria-label="Bulk room moderation"
            >
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setBulkSelecting((value) => !value);
                  setBulkIds([]);
                }}
              >
                {bulkSelecting ? "Cancel selection" : "Select messages"}
              </button>
              {bulkSelecting && (
                <>
                  <span aria-live="polite">{bulkIds.length}/50 selected</span>
                  <button
                    type="button"
                    disabled={busy || !bulkIds.length}
                    onClick={async () => {
                      const reason = window.prompt(
                        "Reason for removing selected room messages (3–500 characters):",
                      );
                      if (
                        !reason ||
                        reason.trim().length < 3 ||
                        reason.trim().length > 500
                      )
                        return;
                      if (
                        !window.confirm(
                          `Remove ${bulkIds.length} selected messages from this room? Original records remain available for authorized review.`,
                        )
                      )
                        return;
                      setBusy(true);
                      setError("");
                      try {
                        await act("room-manage", {
                          room: activeRoom,
                          action: "delete-messages",
                          settings: { messages: bulkIds, reason },
                        });
                        setBulkIds([]);
                        setBulkSelecting(false);
                        setRoomSync((n) => n + 1);
                      } catch (error) {
                        setError((error as Error).message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Remove selected messages
                  </button>
                </>
              )}
            </div>
          )}
          <div
            ref={list}
            className={styles.messages}
            aria-label="Recent messages"
            role="log"
            tabIndex={0}
            onScroll={(event) => {
              const e = event.currentTarget;
              follow.current =
                e.scrollHeight - e.scrollTop - e.clientHeight < 45;
              if (follow.current) setPending(0);
            }}
          >
            {older && messages.length > 0 && (
              <button onClick={() => void more()} disabled={busy}>
                Load older messages
              </button>
            )}
            {!messages.length && (
              <div className={styles.empty}>
                <MessageCircle aria-hidden="true" />
                <p>No messages in this view.</p>
              </div>
            )}
            {messages.length > 0 &&
              !messages.some(
                (item) =>
                  !filter ||
                  `${item.name} ${item.text}`
                    .toLowerCase()
                    .includes(filter.toLowerCase()),
              ) && (
                <div className={styles.empty}>
                  <Search aria-hidden="true" />
                  <p>No messages match “{filter}”.</p>
                </div>
              )}
            {messages
              .filter(
                (item) =>
                  !filter ||
                  `${item.name} ${item.text}`
                    .toLowerCase()
                    .includes(filter.toLowerCase()),
              )
              .map((item) => (
                <article
                  key={item.id}
                  className={
                    item.announcement ? styles.announcement : undefined
                  }
                >
                  <div className={styles.messageHead}>
                    {bulkSelecting &&
                      activeRoom &&
                      roomCapabilities.includes("delete-messages") && (
                        <input
                          type="checkbox"
                          className={styles.messageSelection}
                          aria-label={`Select room message ${item.id}`}
                          checked={bulkIds.includes(item.id)}
                          disabled={
                            busy ||
                            (!bulkIds.includes(item.id) && bulkIds.length >= 50)
                          }
                          onChange={(event) =>
                            setBulkIds((ids) =>
                              event.target.checked
                                ? [...ids, item.id]
                                : ids.filter((id) => id !== item.id),
                            )
                          }
                        />
                      )}
                    <strong>{item.name}</strong>
                    <time
                      title={new Date(item.created).toLocaleString()}
                      dateTime={new Date(item.created).toISOString()}
                    >
                      {time.format(item.created)}
                    </time>
                    <div className={styles.messageActions}>
                      <button
                        type="button"
                        aria-label={`Reply to ${item.name}`}
                        title="Reply"
                        onClick={() => replyTo(item)}
                      >
                        <Reply size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label="Copy message"
                        title="Copy"
                        onClick={() => void copyMessage(item)}
                      >
                        <Copy size={13} />
                      </button>
                      {activeRoom &&
                        ["pin", "delete-messages"].some((cap) =>
                          roomCapabilities.includes(cap),
                        ) &&
                        ["pin", "delete-message"].map(
                          (action) =>
                            (action === "pin"
                              ? roomCapabilities.includes("pin")
                              : roomCapabilities.includes(
                                  "delete-messages",
                                )) && (
                              <button
                                key={action}
                                type="button"
                                aria-label={`${action === "pin" ? "Pin" : "Delete"} room message`}
                                onClick={async () => {
                                  const reason = window.prompt(
                                    "Reason for this room moderation action:",
                                  );
                                  if (!reason || reason.trim().length < 3)
                                    return;
                                  try {
                                    await act("room-manage", {
                                      room: activeRoom,
                                      action,
                                      settings: { message: item.id, reason },
                                    });
                                    setRoomSync((n) => n + 1);
                                  } catch (error) {
                                    setError((error as Error).message);
                                  }
                                }}
                              >
                                {action === "pin" ? "Pin" : "Delete"}
                              </button>
                            ),
                        )}
                      {!item.announcement && (
                        <button
                          type="button"
                          aria-label={`Report message by ${item.name}`}
                          title="Report"
                          onClick={() => {
                            setSelected(item.id);
                            setReporting(true);
                          }}
                        >
                          <Flag aria-hidden="true" size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                  <p>{item.text}</p>
                </article>
              ))}
          </div>
          {pending > 0 && (
            <button
              className={styles.jump}
              onClick={() => {
                if (list.current)
                  list.current.scrollTop = list.current.scrollHeight;
                follow.current = true;
                setPending(0);
              }}
            >
              <ArrowDown size={14} aria-hidden="true" />
              {pending} new {pending === 1 ? "message" : "messages"}
            </button>
          )}
          <div className={styles.chatBottom}>
            {reporting && (
              <div className={styles.report}>
                <label>
                  Message to report
                  <select
                    value={selected ?? ""}
                    onChange={(e) =>
                      setSelected(Number(e.target.value) || null)
                    }
                  >
                    <option value="">Choose a message</option>
                    {messages
                      .filter((m) => !m.announcement)
                      .filter(
                        (m, index, items) =>
                          m.id === selected || index >= items.length - 35,
                      )
                      .reverse()
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}: {m.text.slice(0, 52)}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Reason
                  <input
                    value={reason}
                    maxLength={250}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <button type="button" onClick={() => void submitReport()}>
                  Submit report
                </button>{" "}
                <button type="button" onClick={() => setReporting(false)}>
                  Cancel report
                </button>
              </div>
            )}
            <div className={styles.chatStatus}>
              <span>{name && `Chatting as ${name}`}</span>
              <button
                type="button"
                onClick={() =>
                  setNote(
                    "/username NAME · /online · /clear · /rules · /report · /rooms · /create NAME · /join NAME · /room · /roll [sides] · /flip · /me ACTION",
                  )
                }
              >
                Commands
              </button>
            </div>
            {note && <p role="status">{note}</p>}
            {error && <p role="alert">{error}</p>}
            <form className={styles.compose} onSubmit={send}>
              <textarea
                ref={composer}
                aria-label="Global chat message"
                placeholder="Message or /help"
                value={draft}
                rows={2}
                maxLength={500}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <div className={styles.composeMeta}>
                <span>{draft.length}/500</span>
                <span>Enter to send · Shift+Enter for newline</span>
              </div>
              <button
                className="primary"
                disabled={busy || paused || !draft.trim()}
              >
                <Send size={16} aria-hidden="true" /> <span>Send</span>
              </button>
            </form>
          </div>
        </section>
      )}
      {rules && <RulesDialog close={() => setRules(false)} />}
    </>
  );
}
