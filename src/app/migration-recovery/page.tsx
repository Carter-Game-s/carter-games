import { SITE_ORIGIN, LEGACY_ORIGIN, pageMetadata } from "@/lib/site/urls";
import { DomainDataTransfer } from "@/components/features/domain-data-transfer";
import { SaveManager } from "@/components/features/save-manager";
import { BackupSettings } from "@/components/features/backup-settings";
export const metadata = {
  ...pageMetadata("/migration-recovery", "Move your saved data"),
  robots: { index: false, follow: false },
};
export default function RecoveryPage() {
  return (
    <div className="page">
      <h1>Move to play.thecarter.xyz</h1>
      <p>
        Existing accounts, permanent usernames, rooms, chat and moderation
        records stay in the same database. Sign in again on the new address with
        your existing credentials. Browser access still requires your approved
        account.
      </p>
      <ol>
        <li>
          <a href={LEGACY_ORIGIN + "/migration-recovery"}>
            Open the old-address recovery page
          </a>{" "}
          in the browser that contains your progress. Export your device data
          below. The old data is kept.
        </li>
        <li>
          If you use a guest chat identity, register it through Chat options →
          Account on the old recovery page before leaving. This keeps that
          identity and its room memberships attached to your saved login.
        </li>
        <li>
          <a href={SITE_ORIGIN + "/migration-recovery"}>
            Open the new-address recovery page
          </a>
          , import the file and review conflicts. Sign in again in Chat options
          → Account.
        </li>
      </ol>
      <p>
        Domains cannot share authentication cookies or automatically read each
        other’s browser storage. Transfer happens only through the backup file
        you choose. Do not send passwords or recovery files in public chat.
      </p>
      <DomainDataTransfer />
      <details>
        <summary>Individual game and settings backups</summary>
        <SaveManager />
        <BackupSettings />
      </details>
    </div>
  );
}
