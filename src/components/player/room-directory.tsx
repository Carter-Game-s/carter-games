"use client";
import { useEffect, useState } from "react";
import type { PublicRoom } from "@/lib/player-chat/room-types";
import styles from "./player.module.css";
const icons: Record<string, string> = {
  chat: "◇",
  games: "🎮",
  movies: "🎬",
  music: "♫",
  study: "✎",
};
export function RoomDirectory({
  rooms,
  userId,
  active,
  choose,
}: {
  rooms: PublicRoom[];
  userId: string;
  active: string;
  choose: (id: string) => void;
}) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(""),
    [category, setCategory] = useState("all"),
    [limit, setLimit] = useState(15),
    [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (!userId) return;
    try {
      const saved = JSON.parse(
        localStorage.getItem("community-recent:" + userId) || "[]",
      );
      setRecent(
        Array.isArray(saved)
          ? saved.filter((id: unknown) => typeof id === "string").slice(0, 8)
          : [],
      );
    } catch {
      setRecent([]);
    }
  }, [userId]);
  function visit(id: string) {
    if (id && userId) {
      const next = [id, ...recent.filter((item) => item !== id)].slice(0, 8);
      setRecent(next);
      try {
        localStorage.setItem(
          "community-recent:" + userId,
          JSON.stringify(next),
        );
      } catch {}
    }
    choose(id);
    setOpen(false);
  }
  const joined = rooms.filter((room) => room.memberRole),
    favorites = joined.filter((room) => room.favorite),
    visited = recent
      .map((id) => rooms.find((room) => room.id === id))
      .filter((room): room is PublicRoom => !!room);
  const found = rooms.filter(
    (room) =>
      (category === "all" || (room.category ?? "general") === category) &&
      `${room.name} ${room.description ?? ""}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const button = (room: PublicRoom) => (
    <button
      type="button"
      key={room.id}
      aria-current={active === room.id ? "page" : undefined}
      onClick={() => visit(room.id)}
    >
      <span aria-hidden="true">{icons[room.icon] ?? icons.chat}</span>
      <span>
        {room.name}
        <small>
          {room.visibility ?? "public"}
          {room.memberRole && room.memberRole !== "member"
            ? ` · ${room.memberRole}`
            : ""}
        </small>
      </span>
      {room.unread > 0 && (
        <strong aria-label={`${room.unread} unread`}>
          {room.unread > 99 ? "99+" : room.unread}
        </strong>
      )}
    </button>
  );
  return (
    <details
      className={styles.roomDirectory}
      name="community-tools"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Browse rooms · {joined.length} joined</summary>
      <nav aria-label="Community rooms">
        <button type="button" onClick={() => visit("")}>
          Global Chat
        </button>
        <div className={styles.roomColumns}>
          <aside>
            <h3>Favorites</h3>
            {favorites.length ? (
              favorites.map(button)
            ) : (
              <p>No favorite rooms.</p>
            )}
            <h3>Joined rooms</h3>
            {joined.length ? (
              joined.slice(0, 15).map(button)
            ) : (
              <p>Join a room to keep it here.</p>
            )}
            {visited.length > 0 && (
              <>
                <h3>Recently visited</h3>
                {visited.map(button)}
              </>
            )}
          </aside>
          <section>
            <h3>Discover</h3>
            <label>
              Search rooms
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setLimit(15);
                }}
                maxLength={100}
              />
            </label>
            <label>
              Room category
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setLimit(15);
                }}
              >
                <option value="all">All categories</option>
                {[
                  ...new Set(rooms.map((room) => room.category ?? "general")),
                ].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            {found.slice(0, limit).map(button)}
            {!found.length && <p>No available rooms match.</p>}
            {found.length > limit && (
              <button type="button" onClick={() => setLimit((n) => n + 15)}>
                Show more rooms
              </button>
            )}
          </section>
        </div>
      </nav>
    </details>
  );
}
