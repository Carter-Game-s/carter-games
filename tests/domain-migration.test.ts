import { beforeEach, expect, it, vi } from "vitest";
import {
  exportDeviceBackup,
  restoreDeviceBackup,
  validateDeviceBackup,
} from "@/lib/client/domain-backup";
import { pageMetadata, SITE_ORIGIN } from "@/lib/site/urls";
import robots from "@/app/robots";
import { sameOrigin } from "@/lib/proxy/security";
beforeEach(() => localStorage.clear());
it("exports supported game progress and device data without credentials or active sessions", () => {
  localStorage.setItem(
    "orbit:game:2048:save",
    JSON.stringify({ board: [2, 2, ...Array(14).fill(0)], score: 4 }),
  );
  localStorage.setItem(
    "orbit:media-watchlist",
    JSON.stringify(["night-of-the-living-dead"]),
  );
  localStorage.setItem("moderator-key", "private-test-value");
  localStorage.setItem("orbit:browser-session", "private-session");
  localStorage.setItem("player-chat-id", "private-cookie");
  const value = exportDeviceBackup();
  expect(value.games.saves["2048"].save).toHaveProperty("score", 4);
  expect(JSON.stringify(value)).not.toContain("private-test-value");
  expect(JSON.stringify(value)).not.toContain("private-session");
  expect(JSON.stringify(value)).not.toContain("private-cookie");
  expect(value.data["media-watchlist"]).toEqual(["night-of-the-living-dead"]);
});
it("restores between origins without overwriting existing values unless explicitly chosen", () => {
  localStorage.setItem("orbit:game:2048:highScore", "200");
  const backup = exportDeviceBackup();
  localStorage.clear();
  localStorage.setItem("orbit:game:2048:highScore", "500");
  restoreDeviceBackup(backup);
  expect(localStorage.getItem("orbit:game:2048:highScore")).toBe("500");
  restoreDeviceBackup(backup, true);
  expect(localStorage.getItem("orbit:game:2048:highScore")).toBe("200");
});
it("rejects unknown storage sections, prototype keys, malformed games and unsafe settings", () => {
  const backup = exportDeviceBackup();
  expect(() =>
    validateDeviceBackup({ ...backup, data: { "moderator-key": "secret" } }),
  ).toThrow();
  expect(() =>
    validateDeviceBackup({ ...backup, data: JSON.parse('{"__proto__":{}}') }),
  ).toThrow();
  expect(() =>
    validateDeviceBackup({ ...backup, settings: { constructor: {} } }),
  ).toThrow();
  expect(() =>
    validateDeviceBackup({
      ...backup,
      games: {
        ...backup.games,
        saves: { "2048": { save: { board: [], score: 1 } } },
      },
    }),
  ).toThrow();
});
it("uses the new canonical origin and keeps private/API/recovery pages out of robots indexing", () => {
  expect(pageMetadata("/games/2048").alternates?.canonical).toBe(
    SITE_ORIGIN + "/games/2048",
  );
  expect(robots().sitemap).toBe(SITE_ORIGIN + "/sitemap.xml");
  expect(JSON.stringify(robots().rules)).toContain("/migration-recovery");
});
it("accepts new-origin same-site API requests without allowing old-origin cross-site requests", () => {
  const headers = {
    host: "play.thecarter.xyz",
    "x-forwarded-host": "play.thecarter.xyz",
    "x-forwarded-proto": "https",
    "sec-fetch-site": "same-origin",
    origin: SITE_ORIGIN,
  };
  expect(
    sameOrigin(
      new Request("http://127.0.0.1:3100/api/player-chat", { headers }),
    ),
  ).toBe(true);
  expect(
    sameOrigin(
      new Request("http://127.0.0.1:3100/api/player-chat", {
        headers: { ...headers, origin: "https://play.pageflare.net" },
      }),
    ),
  ).toBe(false);
});

it("rolls back failed imports and leaves credentials and the failed key untouched", () => {
  const backup = exportDeviceBackup();
  localStorage.clear();
  localStorage.setItem("orbit:browser-groups", "original-groups");
  localStorage.setItem("orbit:settings", "original-settings");
  localStorage.setItem("moderator-key", "untouched");
  const native = Storage.prototype.setItem;
  let calls = 0;
  const spy = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(function (this: Storage, key: string, value: string) {
      if (++calls === 2) throw Error("quota");
      native.call(this, key, value);
    });
  try {
    expect(() => restoreDeviceBackup(backup, true)).toThrow(
      "previous values were restored",
    );
    expect(localStorage.getItem("orbit:browser-groups")).toBe(
      "original-groups",
    );
    expect(localStorage.getItem("orbit:settings")).toBe("original-settings");
    expect(localStorage.getItem("moderator-key")).toBe("untouched");
  } finally {
    spy.mockRestore();
  }
});
