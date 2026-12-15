import { PREFIX } from "@/lib/storage";
import {
  exportSaves,
  settingsBackup,
  validateSaveBackup,
  validateSettingsBackup,
  validJSON,
  type SaveBackup,
} from "./backups";
import { validStats, validAchievements } from "./gaming";
import { validConversations } from "./conversations";
import { object, text, finite } from "./validation";
export const deviceBackupLimit = 16 * 1024 * 1024;
const strings = (v: unknown) =>
  Array.isArray(v) && v.length <= 1000 && v.every((x) => text(x, 4096));
const validators: Record<string, (v: unknown) => boolean> = {
  statistics: validStats,
  achievements: validAchievements,
  conversations: validConversations,
  recentGames: strings,
  searches: strings,
  "media-favorites": strings,
  "media-watchlist": strings,
  "media-progress": (v) =>
    object(v) &&
    Object.keys(v).length <= 1000 &&
    Object.entries(v).every(
      ([k, n]) =>
        /^[a-z0-9][a-z0-9-]{0,79}(?:\/\d{1,5}\/\d{1,5})?$/.test(k) && finite(n),
    ),
  "sound-favorites": (v) =>
    Array.isArray(v) &&
    v.length <= 1000 &&
    v.every(
      (s) =>
        object(s) &&
        Number.isSafeInteger(s.id) &&
        Number(s.id) > 0 &&
        text(s.name, 200) &&
        text(s.category, 80) &&
        typeof s.filename === "string" &&
        /^[a-zA-Z0-9_-]+\.(mp3|wav|ogg)$/i.test(s.filename) &&
        typeof s.slug === "string" &&
        /^[a-zA-Z0-9_-]{1,250}$/.test(s.slug),
    ),
};
export type DeviceBackup = {
  format: "getmoremath-device";
  version: 1;
  created: number;
  source: string;
  games: SaveBackup;
  settings: Record<string, unknown>;
  data: Record<string, unknown>;
};
export function validateDeviceBackup(value: unknown): DeviceBackup {
  if (
    !object(value) ||
    value.format !== "getmoremath-device" ||
    value.version !== 1 ||
    !finite(value.created) ||
    !text(value.source, 200) ||
    !object(value.data) ||
    !validJSON(value.data)
  )
    throw Error("Unsupported device backup.");
  const url = new URL(String(value.source));
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.origin !== value.source
  )
    throw Error("Invalid backup origin.");
  validateSaveBackup(value.games);
  validateSettingsBackup({
    format: "carter-settings",
    version: 1,
    preferences: value.settings,
  });
  for (const [key, data] of Object.entries(value.data))
    if (!Object.hasOwn(validators, key) || !validators[key](data))
      throw Error("Invalid device data section: " + key);
  if (
    new TextEncoder().encode(JSON.stringify(value)).length > deviceBackupLimit
  )
    throw Error(
      "Device backup exceeds 16 MB. Use individual game exports instead.",
    );
  return value as DeviceBackup;
}
export function exportDeviceBackup(): DeviceBackup {
  const data: Record<string, unknown> = {};
  for (const [key, validate] of Object.entries(validators)) {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) continue;
    const value = JSON.parse(raw);
    if (!validate(value))
      throw Error(
        "Repair or export this section separately before migration: " + key,
      );
    data[key] = value;
  }
  return validateDeviceBackup({
    format: "getmoremath-device",
    version: 1,
    created: Date.now(),
    source: location.origin,
    games: exportSaves(),
    settings: settingsBackup().preferences,
    data,
  });
}
export function restoreDeviceBackup(value: unknown, overwrite = false) {
  const backup = validateDeviceBackup(value),
    entries = new Map<string, string>();
  for (const [key, v] of Object.entries({ ...backup.settings, ...backup.data }))
    entries.set(PREFIX + key, JSON.stringify(v));
  for (const [slug, save] of Object.entries(backup.games.saves))
    for (const [key, v] of Object.entries(save))
      entries.set(PREFIX + `game:${slug}:${key}`, JSON.stringify(v));
  const previous = new Map<string, string | null>();
  const written = new Set<string>();
  try {
    for (const [key, v] of entries) {
      const old = localStorage.getItem(key);
      if (!overwrite && old !== null) continue;
      previous.set(key, old);
      localStorage.setItem(key, v);
      written.add(key);
      if (localStorage.getItem(key) !== v)
        throw Error("Storage refused a save.");
    }
  } catch {
    let partial = false;
    // Free only successfully changed keys first, then restore their originals.
    // A failed setItem is atomic and must not cause deletion of its old value.
    for (const key of written) {
      try {
        localStorage.removeItem(key);
      } catch {
        partial = true;
      }
    }
    for (const key of written) {
      const old = previous.get(key);
      if (old !== null && old !== undefined)
        try {
          localStorage.setItem(key, old);
        } catch {
          partial = true;
        }
    }
    throw Error(
      partial
        ? "Storage is unavailable; restoration may be partial. Keep your original backup."
        : "Restoration failed; previous values were restored. Keep your original backup.",
    );
  }
  window.dispatchEvent(new Event("orbit-storage"));
  return previous.size;
}
