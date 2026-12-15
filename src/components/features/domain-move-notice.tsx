"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SITE_ORIGIN } from "@/lib/site/urls";
export function DomainMoveNotice() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try {
      setVisible(
        location.origin === SITE_ORIGIN &&
          localStorage.getItem("getmoremath-domain-move-seen") !== "1",
      );
    } catch {
      setVisible(location.origin === SITE_ORIGIN);
    }
  }, []);
  if (!visible) return null;
  return (
    <aside
      className="panel"
      aria-label="Website address changed"
      style={{ margin: ".75rem auto", maxWidth: 1120 }}
    >
      <strong>We moved to play.thecarter.xyz</strong>
      <p>
        Your account, chat and moderation records are preserved. Sign in again
        with your existing username and password. Browser cookies and device
        saves do not transfer between domains.
      </p>
      <Link href="/migration-recovery">
        Bring your saved progress and preferences
      </Link>{" "}
      <button
        type="button"
        onClick={() => {
          try {
            localStorage.setItem("getmoremath-domain-move-seen", "1");
          } catch {}
          setVisible(false);
        }}
      >
        Dismiss migration notice
      </button>
    </aside>
  );
}
