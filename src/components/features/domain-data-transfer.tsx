"use client";
import { useState } from "react";
import {
  deviceBackupLimit,
  exportDeviceBackup,
  restoreDeviceBackup,
  validateDeviceBackup,
  type DeviceBackup,
} from "@/lib/client/domain-backup";
import { downloadJSON, readBackupFile } from "@/lib/client/validation";
export function DomainDataTransfer() {
  const [backup, setBackup] = useState<DeviceBackup | null>(null),
    [overwrite, setOverwrite] = useState(false),
    [message, setMessage] = useState("");
  return (
    <section className="panel" aria-label="Device data migration">
      <h2>Move this device’s saved data</h2>
      <p>
        Export on the old address, then import this file on the new address in
        each browser/device you use. This includes supported game saves,
        preferences, favorites, movie progress, statistics and saved AI
        conversations. Keep the file private. Nothing is uploaded to the server.
      </p>
      <p>
        Cookies, passwords, administrator keys and active browser sessions are
        excluded. External games’ private or remote storage cannot be read by
        this site. Close games before restoring data.
      </p>
      <div className="feature-actions">
        <button
          onClick={() => {
            try {
              downloadJSON(
                "getmoremath-device-backup.json",
                exportDeviceBackup(),
              );
              setMessage(
                "Device backup downloaded. The original data remains on this browser.",
              );
            } catch (e) {
              setMessage((e as Error).message);
            }
          }}
        >
          Export device data
        </button>
        <label className="button">
          Import device backup
          <input
            type="file"
            aria-label="Import device data"
            accept="application/json,.json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                setBackup(
                  validateDeviceBackup(
                    await readBackupFile(file, deviceBackupLimit),
                  ),
                );
                setMessage("");
              } catch (error) {
                setMessage((error as Error).message);
              }
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {backup && (
        <div className="backup-preview">
          <h3>Review device backup</h3>
          <p>
            Source: {backup.source} · Created{" "}
            {new Date(backup.created).toLocaleString("en-US")} ·{" "}
            {Object.keys(backup.games.saves).length} games
          </p>
          <label>
            <input
              type="checkbox"
              checked={overwrite}
              onChange={(e) => setOverwrite(e.target.checked)}
            />
            Replace conflicting local entries. Otherwise keep existing values.
          </label>
          <button
            onClick={() => {
              if (
                !confirm(
                  "Restore this device backup? Close all games before continuing.",
                )
              )
                return;
              try {
                const count = restoreDeviceBackup(backup, overwrite);
                setMessage(
                  `Restored ${count} entries. Reload the website to use the restored data.`,
                );
                setBackup(null);
              } catch (e) {
                setMessage((e as Error).message);
              }
            }}
          >
            Restore device data
          </button>
          <button onClick={() => setBackup(null)}>Cancel device restore</button>
        </div>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
