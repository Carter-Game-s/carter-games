#!/usr/bin/env python3
"""Safely add a TMDB read token to Carter Games' private systemd environment."""

from __future__ import annotations

import getpass
import grp
import os
import pwd
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ENV_FILE = Path("/etc/carter-player-chat.env")
SERVICE = "carter-games-production.service"


def fail(message: str) -> "NoReturn":
    print(message, file=sys.stderr)
    raise SystemExit(1)


def main() -> None:
    if os.geteuid() != 0:
        fail("Run this script with sudo on the Carter Games VPS.")
    if not ENV_FILE.is_file() or ENV_FILE.is_symlink():
        fail("The expected private service environment file is unavailable.")
    try:
        account = pwd.getpwnam("carter-games")
        group = grp.getgrgid(account.pw_gid)
    except KeyError:
        fail("The Carter Games service account could not be found.")

    token = getpass.getpass("TMDB API Read Access Token (input hidden): ").strip()
    if not token or len(token) > 4096 or any(char.isspace() for char in token):
        fail("The token is empty or has an invalid format.")
    if any(char not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._~-" for char in token):
        fail("The token contains unsupported characters; no configuration was changed.")
    confirm = input("Install the token and restart Carter Games? [y/N] ").strip().lower()
    if confirm != "y":
        print("Cancelled. No configuration was changed.")
        return

    old = ENV_FILE.read_bytes()
    backup = ENV_FILE.with_name(
        f"{ENV_FILE.name}.backup-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}"
    )
    shutil.copy2(ENV_FILE, backup)
    os.chmod(backup, 0o600)
    lines = old.decode("utf-8").splitlines()
    lines = [line for line in lines if not line.startswith("TMDB_API_READ_ACCESS_TOKEN=")]
    lines.append(f"TMDB_API_READ_ACCESS_TOKEN={token}")
    content = ("\n".join(lines) + "\n").encode("utf-8")
    temp_name: str | None = None
    try:
        fd, temp_name = tempfile.mkstemp(prefix=".carter-env-", dir=str(ENV_FILE.parent))
        with os.fdopen(fd, "wb") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.chown(temp_name, 0, group.gr_gid)
        os.chmod(temp_name, 0o640)
        os.replace(temp_name, ENV_FILE)
        subprocess.run(["systemctl", "restart", SERVICE], check=True, timeout=90)
        active = subprocess.run(
            ["systemctl", "is-active", "--quiet", SERVICE], check=False, timeout=10
        ).returncode == 0
        if not active:
            raise RuntimeError("Carter Games did not become active after restart.")
    except Exception:
        if temp_name and os.path.exists(temp_name):
            os.unlink(temp_name)
        shutil.copy2(backup, ENV_FILE)
        os.chown(ENV_FILE, 0, group.gr_gid)
        os.chmod(ENV_FILE, 0o640)
        subprocess.run(["systemctl", "restart", SERVICE], check=False, timeout=90)
        fail("Setup failed. Previous configuration was restored; check service status privately.")
    finally:
        token = ""
        content = b""
        old = b""

    print("TMDB token installed. Carter Games service is active. The token was not displayed.")
    print(f"A root-only configuration backup was created at {backup}.")


if __name__ == "__main__":
    main()
