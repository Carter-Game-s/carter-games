import {
  mkdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

const fnaeAssets = new Set([
  "data",
  "wasm",
  "video",
  "framework",
  "loader",
  "services",
]);
const fnaeCache = (
  blob: string,
  root = path.join(process.cwd(), ".game-cache"),
) => path.join(root, `fnae-assets-${blob}`);
const fnaePending = new Map<string, Promise<Buffer>>();

/**
 * Move the Unity bundle's already-gzipped resources out of the 150 MB HTML
 * document. This removes base64 transfer overhead, permits immutable caching
 * of each asset, and lets the browser request assets in parallel.
 */
export async function prepareFiveNightsBundle(
  data: Uint8Array<ArrayBufferLike>,
  blob: string,
  cacheRoot = path.join(process.cwd(), ".game-cache"),
) {
  if (!/^[a-f0-9]{40}$/.test(blob))
    throw new Error("Five Nights asset version is invalid.");
  const cacheDir = fnaeCache(blob, cacheRoot);
  const htmlFile = path.join(cacheDir, "index.html");
  const hit = await readFile(htmlFile).catch(() => undefined);
  if (hit) return hit;
  const existing = fnaePending.get(htmlFile);
  if (existing) return existing;

  const pending = (async () => {
    const source = Buffer.from(data);
    const output: Buffer[] = [];
    const open = Buffer.from(
      '<script type="application/octet-stream" id="asset-',
    );
    const attributeEnd = Buffer.from('">');
    const close = Buffer.from("</script>");
    let cursor = 0;
    const seen = new Set<string>();

    await mkdir(cacheDir, { recursive: true });
    while (true) {
      const start = source.indexOf(open, cursor);
      if (start < 0) break;
      const nameStart = start + open.length;
      const nameEnd = source.indexOf(attributeEnd, nameStart);
      const payloadStart = nameEnd < 0 ? -1 : nameEnd + attributeEnd.length;
      const payloadEnd =
        payloadStart < 0 ? -1 : source.indexOf(close, payloadStart);
      if (nameEnd < 0 || payloadEnd < 0)
        throw new Error("Five Nights asset markup is incomplete.");
      const name = source.toString("ascii", nameStart, nameEnd);
      if (!fnaeAssets.has(name) || seen.has(name))
        throw new Error("Five Nights bundle contains an unexpected asset.");
      seen.add(name);

      const payload = Buffer.from(
        source.toString("ascii", payloadStart, payloadEnd).trim(),
        "base64",
      );
      if (
        payload.length < 2 ||
        payload.length > 100 * 1024 * 1024 ||
        payload[0] !== 0x1f ||
        payload[1] !== 0x8b
      )
        throw new Error(`Five Nights ${name} asset is not a gzip stream.`);
      const assetFile = path.join(cacheDir, `${name}.gz`);
      const tempFile = `${assetFile}.${process.pid}.tmp`;
      try {
        await writeFile(tempFile, payload, { mode: 0o644 });
        await rename(tempFile, assetFile);
      } finally {
        await unlink(tempFile).catch(() => {});
      }

      output.push(source.subarray(cursor, start));
      output.push(
        Buffer.from(
          `<script type="application/octet-stream" id="asset-${name}" data-url="/api/offline-games/pack-five-nights-at-epsteins/assets/${name}?v=${blob}"></script>`,
        ),
      );
      cursor = payloadEnd + close.length;
    }

    if (seen.size !== fnaeAssets.size)
      throw new Error("Five Nights bundle is missing required assets.");
    output.push(source.subarray(cursor));
    let prepared = Buffer.concat(output);
    const currentAssetRead = Buffer.from(
      "  const encoded = element.textContent.trim();\n  element.remove();",
    );
    const oldAssetRead = Buffer.from(
      "let encoded=element.textContent;let offset=0;element.remove();",
    );
    const replacementCurrent = Buffer.from(
      "  const assetUrl = element.dataset.url;\n  element.remove();\n  if (assetUrl) {\n    const response = await fetch(assetUrl, { cache: 'force-cache', credentials: 'omit' });\n    if (!response.ok || !response.body) throw new Error('A bundled game asset could not be fetched (' + response.status + ')');\n    const decompressed = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();\n    return URL.createObjectURL(new Blob([decompressed], { type }));\n  }\n  const encoded = element.textContent.trim();",
    );
    const replacementOld = Buffer.from(
      "const assetUrl=element.dataset.url;element.remove();if(assetUrl){const response=await fetch(assetUrl,{cache:'force-cache',credentials:'omit'});if(!response.ok||!response.body)throw new Error('A bundled game asset could not be fetched ('+response.status+')');const blob=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).blob();return URL.createObjectURL(new Blob([blob],{type}))}let encoded=element.textContent;let offset=0;",
    );
    const assetReadAt = prepared.indexOf(currentAssetRead);
    const oldAssetReadAt = prepared.indexOf(oldAssetRead);
    if (assetReadAt >= 0) {
      prepared = Buffer.concat([
        prepared.subarray(0, assetReadAt),
        replacementCurrent,
        prepared.subarray(assetReadAt + currentAssetRead.length),
      ]);
    } else if (oldAssetReadAt >= 0) {
      prepared = Buffer.concat([
        prepared.subarray(0, oldAssetReadAt),
        replacementOld,
        prepared.subarray(oldAssetReadAt + oldAssetRead.length),
      ]);
    } else {
      throw new Error("Five Nights asset loader could not be optimized.");
    }

    const tempHtml = `${htmlFile}.${process.pid}.tmp`;
    try {
      await writeFile(tempHtml, prepared, { mode: 0o644 });
      await rename(tempHtml, htmlFile);
    } finally {
      await unlink(tempHtml).catch(() => {});
    }
    return prepared;
  })().finally(() => fnaePending.delete(htmlFile));
  fnaePending.set(htmlFile, pending);
  return pending;
}

export async function readPreparedFiveNightsBundle(
  blob: string,
  cacheRoot = path.join(process.cwd(), ".game-cache"),
) {
  if (!/^[a-f0-9]{40}$/.test(blob)) return undefined;
  const cacheDir = fnaeCache(blob, cacheRoot);
  const ready = await Promise.all(
    ["index.html", ...[...fnaeAssets].map((name) => `${name}.gz`)].map((file) =>
      stat(path.join(cacheDir, file)).then((info) => info.isFile()),
    ),
  ).catch(() => undefined);
  if (!ready?.every(Boolean)) return undefined;
  return readFile(path.join(cacheDir, "index.html"));
}

export async function readFiveNightsAsset(
  name: string,
  blob: string,
  cacheRoot = path.join(process.cwd(), ".game-cache"),
) {
  if (!fnaeAssets.has(name)) return undefined;
  if (!/^[a-f0-9]{40}$/.test(blob)) return undefined;
  return readFile(path.join(fnaeCache(blob, cacheRoot), `${name}.gz`)).catch(
    () => undefined,
  );
}

export function preparePackedGame(
  slug: string,
  data: Uint8Array<ArrayBufferLike>,
) {
  if (slug !== "pack-2048") return data;

  // The upstream single-file 2048 page references a stylesheet that is not
  // included in its pinned HTML blob. Remove only that missing optional font
  // import so the game uses its existing system-font fallback offline.
  const html = Buffer.from(data).toString("utf8");
  return Buffer.from(
    html.replace(
      /@import\s+url\(["']?fonts\/clear-sans\.css["']?\)\s*;?/gi,
      "",
    ),
  );
}
