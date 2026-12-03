import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

let cached: Promise<{ prefix: string; revision: string }> | undefined;

export function gameRuntime() {
  cached ??= readFile(
    path.join(process.cwd(), "public/offline-game-runtime.js"),
    "utf8",
  )
    .then((script) => ({
      prefix: `<script>${script}</script>\n`,
      revision: createHash("sha256").update(script).digest("hex"),
    }))
    .catch((error) => {
      cached = undefined;
      throw error;
    });
  return cached;
}
