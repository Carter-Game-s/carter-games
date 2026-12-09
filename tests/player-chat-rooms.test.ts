import { describe, expect, it } from "vitest";
import { createRoom } from "@/lib/player-chat/rooms";

describe("public chat room names", () => {
  it("rejects reserved and malformed names before persistence", () => {
    expect(() => createRoom({ id: "test" }, "Global")).toThrow("reserved");
    expect(() => createRoom({ id: "test" }, "x")).toThrow("3–24");
    expect(() => createRoom({ id: "test" }, "room!name")).toThrow("3–24");
  });
});
