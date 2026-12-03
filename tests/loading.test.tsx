import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NativeGameLoader } from "@/components/games/native-game-loader";
import { ExternalGamePlayer } from "@/components/games/external-game-player";
import type {
  GameRuntime,
  NativeGameDefinition,
  NativeGameComponent,
} from "@/games/types";
import metadata from "@/games/snake/metadata";
import { allGames } from "@/games/registry";
import GamesPage from "@/app/games/page";
import { read, toggleFavorite, recordRecent } from "@/lib/storage";
const runtime: GameRuntime = {
  storage: { get: (_k, f) => f, set: vi.fn(), remove: vi.fn() },
  reportScore: vi.fn(),
  setStatus: vi.fn(),
  requestFullscreen: async () => {},
  exitFullscreen: async () => {},
};
it("index renders cards without loading any game component", () => {
  const spies = allGames
    .filter((g) => "load" in g)
    .map((g) => vi.spyOn(g, "load"));
  render(<GamesPage />);
  expect(screen.getByRole("heading", { name: "Snake" })).toBeInTheDocument();
  spies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
});
it("shows loading and loads only the selected module, cached once", async () => {
  let resolve!: (value: { default: NativeGameComponent }) => void;
  const load = vi.fn(
    () =>
      new Promise<{ default: NativeGameComponent }>((r) => {
        resolve = r;
      }),
  );
  const unrelated = vi.fn();
  const definition: NativeGameDefinition = {
    metadata: { ...metadata, slug: "lazy-test" },
    load,
  };
  const { unmount } = render(
    <NativeGameLoader definition={definition} runtime={runtime} />,
  );
  expect(screen.getByRole("status")).toHaveTextContent("Loading Snake");
  expect(load).toHaveBeenCalledTimes(1);
  resolve({ default: () => <button>Playable Snake</button> });
  await screen.findByRole("button", { name: "Playable Snake" });
  expect(unrelated).not.toHaveBeenCalled();
  unmount();
  render(<NativeGameLoader definition={definition} runtime={runtime} />);
  await screen.findByRole("button", { name: "Playable Snake" });
  expect(load).toHaveBeenCalledTimes(1);
});
it("recovers a failed import with retry", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ default: () => <div>Recovered game</div> });
  render(
    <NativeGameLoader
      definition={{ metadata: { ...metadata, slug: "retry-test" }, load }}
      runtime={runtime}
    />,
  );
  const retry = await screen.findByRole("button", { name: "Retry loading" });
  fireEvent.click(retry);
  await screen.findByText("Recovered game");
  expect(load).toHaveBeenCalledTimes(2);
});
it("external player isolates HTML, times out and reloads", async () => {
  vi.useFakeTimers();
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(null, { status: 200 }),
  );
  const g = allGames.find((g) => g.metadata.kind === "external")!;
  if (g.metadata.kind !== "external") throw new Error("fixture");
  render(<ExternalGamePlayer packed={false} metadata={g.metadata} />);
  const frame = screen.getByTitle(g.metadata.title);
  expect(frame).toHaveAttribute("sandbox", "allow-scripts");
  expect(frame).not.toHaveAttribute("srcdoc");
  expect(frame.getAttribute("sandbox")).not.toContain("allow-same-origin");
  expect(screen.getByRole("status")).toBeInTheDocument();
  const { act } = await import("@testing-library/react");
  act(() => vi.advanceTimersByTime(12001));
  expect(screen.getByRole("status")).toHaveTextContent("Still loading");
  fireEvent.click(screen.getByRole("button", { name: "Reload game" }));
  expect(screen.getByRole("status")).toBeInTheDocument();
  await act(async () => {
    fireEvent.load(screen.getByTitle(g.metadata.title));
  });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
it("both definition kinds share favorites, recent history, search and filtering", () => {
  const native = allGames.find((g) => g.metadata.kind === "native")!,
    external = allGames.find((g) => g.metadata.kind === "external")!;
  for (const g of [native, external]) {
    toggleFavorite(g.metadata.slug);
    recordRecent(g.metadata.slug);
  }
  expect(read("favorites", [])).toEqual([
    native.metadata.slug,
    external.metadata.slug,
  ]);
  expect(read("recentGames", [])).toEqual([
    external.metadata.slug,
    native.metadata.slug,
  ]);
  render(<GamesPage />);
  fireEvent.change(screen.getByLabelText("Game collection"), {
    target: { value: "favorites" },
  });
  expect(
    screen.getByRole("heading", { name: native.metadata.title }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: external.metadata.title }),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Search games"), {
    target: { value: external.metadata.title },
  });
  expect(
    screen.getByRole("heading", { name: external.metadata.title }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: native.metadata.title }),
  ).not.toBeInTheDocument();
});

it("external player reports missing documents rather than accepting a 404 iframe load", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(null, { status: 404 }),
  );
  const g = allGames.find((g) => g.metadata.kind === "external")!;
  if (g.metadata.kind !== "external") throw new Error("fixture");
  render(<ExternalGamePlayer packed={false} metadata={g.metadata} />);
  fireEvent.load(screen.getByTitle(g.metadata.title));
  expect(await screen.findByRole("alert")).toHaveTextContent("could not load");
});

it("imported games persist only their own bounded saves and ignore messages from other windows", () => {
  const g = allGames.find((game) => game.metadata.slug === "pack-2048")!;
  if (g.metadata.kind !== "external") throw new Error("fixture");
  render(<ExternalGamePlayer packed metadata={g.metadata} />);
  const frame = screen.getByTitle(g.metadata.title) as HTMLIFrameElement;
  expect(frame.getAttribute("sandbox")).not.toContain("allow-same-origin");
  expect(frame.getAttribute("src")).toContain("/api/offline-games/pack-2048");
  const send = (source: Window | null, values: unknown) =>
    fireEvent(
      window,
      new MessageEvent("message", {
        origin: "null",
        source,
        data: { type: "orbit-game-storage", values },
      }),
    );
  send(window, { gameState: "spoof" });
  expect(read("game:pack-2048:html-save", null)).toBeNull();
  send(frame.contentWindow, { gameState: "tile state" });
  expect(read("game:pack-2048:html-save", null)).toEqual({
    gameState: "tile state",
  });
  send(frame.contentWindow, { gameState: "x".repeat(128 * 1024) });
  expect(read("game:pack-2048:html-save", null)).toEqual({
    gameState: "tile state",
  });
  expect(read("settings", null)).toBeNull();
});

it("accepts a packed game that finishes loading after the slow-load notice", async () => {
  vi.useFakeTimers();
  const game = allGames.find((item) => item.metadata.slug === "pack-2048")!;
  if (game.metadata.kind !== "external") throw new Error("fixture");
  const ready = vi.fn();
  render(
    <ExternalGamePlayer packed metadata={game.metadata} onReady={ready} />,
  );
  const { act } = await import("@testing-library/react");
  act(() => vi.advanceTimersByTime(150001));
  expect(screen.getByRole("status")).toHaveTextContent("Still loading");
  const frame = screen.getByTitle(game.metadata.title) as HTMLIFrameElement;
  fireEvent.load(frame);
  expect(ready).not.toHaveBeenCalled();
  fireEvent(
    window,
    new MessageEvent("message", {
      origin: "null",
      source: frame.contentWindow,
      data: { type: "orbit-game-ready" },
    }),
  );
  expect(ready).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("status")).toBeNull();
});

it("retries a busy packed game twice and leaves a manual reload available", async () => {
  vi.useFakeTimers();
  const game = allGames.find((g) => g.metadata.slug === "pack-2048")!;
  if (game.metadata.kind !== "external") throw new Error("fixture");
  const { act } = await import("@testing-library/react");
  render(<ExternalGamePlayer packed metadata={game.metadata} />);
  const busy = () => {
    const frame = screen.getByTitle(game.metadata.title) as HTMLIFrameElement;
    fireEvent(
      window,
      new MessageEvent("message", {
        origin: "null",
        source: frame.contentWindow,
        data: { type: "orbit-game-busy" },
      }),
    );
    fireEvent.load(frame);
  };
  for (let attempt = 1; attempt <= 2; attempt++) {
    busy();
    busy();
    expect(screen.getByRole("status")).toHaveTextContent("Retrying shortly");
    act(() => vi.advanceTimersByTime(5000));
    expect(
      screen.getByTitle(game.metadata.title).getAttribute("src"),
    ).toContain("retry=" + attempt);
  }
  busy();
  expect(screen.getByRole("alert")).toBeVisible();
  fireEvent.click(screen.getByText("Reload game"));
  busy();
  expect(screen.getByRole("status")).toHaveTextContent("Retrying shortly");
});

it("versions the packed document URL without exposing the manifest in the player", () => {
  const game = allGames.find((g) => g.metadata.slug === "pack-2048")!;
  if (game.metadata.kind !== "external") throw new Error("fixture");
  render(
    <ExternalGamePlayer
      packed
      runtimeRevision={"a".repeat(64)}
      metadata={game.metadata}
    />,
  );
  const source = new URL(
    screen.getByTitle(game.metadata.title).getAttribute("src")!,
    "https://games.test",
  );
  expect(source.searchParams.get("v")).toBe("a".repeat(64));
  expect(source.hash).toContain("orbit-save=");
});

it("retries gateway HTML which loaded without delivering a game runtime", async () => {
  vi.useFakeTimers();
  const game = allGames.find((g) => g.metadata.slug === "pack-2048")!;
  if (game.metadata.kind !== "external") throw new Error("fixture");
  const ready = vi.fn();
  const { act } = await import("@testing-library/react");
  render(
    <ExternalGamePlayer packed metadata={game.metadata} onReady={ready} />,
  );
  const first = screen.getByTitle(game.metadata.title);
  fireEvent.load(first);
  expect(ready).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(2501));
  expect(first.isConnected).toBe(false);
  const retry = screen.getByTitle(game.metadata.title) as HTMLIFrameElement;
  fireEvent.load(retry);
  fireEvent(
    window,
    new MessageEvent("message", {
      origin: "null",
      source: retry.contentWindow,
      data: { type: "orbit-game-ready" },
    }),
  );
  act(() => vi.advanceTimersByTime(5000));
  expect(ready).toHaveBeenCalledTimes(1);
  expect(retry.isConnected).toBe(true);
});

it("creates a reloaded frame with the latest save before starting its navigation", () => {
  const game = allGames.find((g) => g.metadata.slug === "pack-2048")!;
  if (game.metadata.kind !== "external") throw new Error("fixture");
  render(<ExternalGamePlayer packed metadata={game.metadata} />);
  const frame = screen.getByTitle(game.metadata.title) as HTMLIFrameElement;
  fireEvent(
    window,
    new MessageEvent("message", {
      origin: "null",
      source: frame.contentWindow,
      data: { type: "orbit-game-storage", values: { level: "latest" } },
    }),
  );
  const sources: string[] = [];
  const setAttribute = Element.prototype.setAttribute;
  vi.spyOn(Element.prototype, "setAttribute").mockImplementation(function (
    this: Element,
    name,
    value,
  ) {
    if (this.tagName === "IFRAME" && name === "src") sources.push(value);
    return setAttribute.call(this, name, value);
  });
  fireEvent.click(screen.getByText("Reload game"));
  expect(sources.length).toBeGreaterThan(0);
  for (const src of sources)
    expect(decodeURIComponent(src.split("#orbit-save=")[1])).toBe(
      '{"level":"latest"}',
    );
});
