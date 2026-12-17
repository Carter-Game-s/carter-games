import { mkdtemp, readFile, rm } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  prepareFiveNightsBundle,
  preparePackedGame,
  readFiveNightsAsset,
  readPreparedFiveNightsBundle,
} from "@/lib/offline-games/prepare";

describe("packed game preparation", () => {
  it("leaves unrelated game payloads unchanged", () => {
    const payload = Buffer.from("unmodified game");
    expect(preparePackedGame("pack-another-game", payload)).toBe(payload);
  });

  it("keeps the existing 2048 missing-font fix", () => {
    const html =
      '<style>@import url("fonts/clear-sans.css");body{color:red}</style>';
    expect(
      Buffer.from(preparePackedGame("pack-2048", Buffer.from(html))).toString(),
    ).toBe("<style>body{color:red}</style>");
  });

  it("moves each validated gzip asset into immutable-fetch placeholders", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "fnae-assets-test-"));
    const names = ["data", "wasm", "video", "framework", "loader", "services"];
    const html =
      names
        .map(
          (name) =>
            `<script type="application/octet-stream" id="asset-${name}">${gzipSync(Buffer.from(name)).toString("base64")}</script>`,
        )
        .join("\n") +
      "<script>  const encoded = element.textContent.trim();\n  element.remove(); function fail(error) {}</script>";
    try {
      const prepared = await prepareFiveNightsBundle(
        Buffer.from(html),
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        root,
      );
      const output = prepared.toString();
      expect(output).toContain(
        "/api/offline-games/pack-five-nights-at-epsteins/assets/data?v=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      );
      expect(output).toContain("DecompressionStream('gzip')");
      expect(output).not.toContain("H4sI");
      expect(
        await readFile(
          path.join(
            root,
            "fnae-assets-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "data.gz",
          ),
        ),
      ).toEqual(gzipSync(Buffer.from("data")));
      expect(
        await readFiveNightsAsset(
          "data",
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          root,
        ),
      ).toEqual(gzipSync(Buffer.from("data")));
      expect(
        await readPreparedFiveNightsBundle(
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          root,
        ),
      ).toEqual(prepared);
      expect(
        await readFiveNightsAsset(
          "unknown",
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          root,
        ),
      ).toBeUndefined();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
