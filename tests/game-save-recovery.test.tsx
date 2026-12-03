import { expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Game from "@/games/2048/game";
import metadata from "@/games/2048/metadata";
import type { GameRuntime } from "@/games/types";

it("initializes a playable 2048 board when an older save has a missing board", () => {
  const runtime: GameRuntime = {
    storage: {
      get: <T,>() => ({ board: null, score: 0 }) as T,
      set: vi.fn(),
      remove: vi.fn(),
    },
    setStatus: vi.fn(),
    reportScore: vi.fn(),
    requestFullscreen: async () => {},
    exitFullscreen: async () => {},
  };
  render(<Game metadata={metadata} runtime={runtime} />);
  const board = screen.getByLabelText("2048 board");
  expect(board.children).toHaveLength(16);
  expect(board.querySelectorAll(".value").length).toBe(2);
  for (const name of ["Move left", "Move up", "Move right", "Move down"])
    fireEvent.click(screen.getByRole("button", { name }));
  expect(runtime.storage.set).toHaveBeenCalledWith(
    "save",
    expect.objectContaining({ board: expect.any(Array) }),
  );
  expect(screen.getByRole("status")).toHaveTextContent("playing");
});
