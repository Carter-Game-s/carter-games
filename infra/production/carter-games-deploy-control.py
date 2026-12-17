#!/usr/bin/python3
"""Restricted deployment control and worker for Carter Games.

Only the status/deploy/rollback verbs are accepted. Deployment always uses the
existing updater and rollback only selects a previous verified release.
"""

import datetime
import contextlib
import fcntl
import grp
import io
import json
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import time
import uuid

ROOT = pathlib.Path("/opt/carter-games-production")
SOURCE = pathlib.Path("/opt/carter-games")
STATE_DIR = pathlib.Path("/var/lib/carter-games-deployer")
STATE_FILE = STATE_DIR / "state.json"
LOG_FILE = STATE_DIR / "worker.log"
CONTROL_LOCK = pathlib.Path("/run/lock/carter-games-deployment-control.lock")
WORKER_UNIT = "carter-games-deployment-worker.service"
UPDATER = "/usr/local/sbin/carter-games-update"


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def read_state():
    try:
        value = json.loads(STATE_FILE.read_text())
        if isinstance(value, dict):
            return value
    except (OSError, ValueError):
        pass
    return {"phase": "idle", "history": []}


def write_state(value):
    STATE_DIR.mkdir(mode=0o750, parents=True, exist_ok=True)
    temp = STATE_FILE.with_suffix(".tmp")
    temp.write_text(json.dumps(value, separators=(",", ":")))
    os.chmod(temp, 0o640)
    os.chown(temp, 0, deployment_gid())
    os.replace(temp, STATE_FILE)


def command(args, timeout=5):
    return subprocess.run(args, check=False, capture_output=True, text=True, timeout=timeout)


def deployment_gid():
    try:
        return grp.getgrnam("carter-games").gr_gid
    except KeyError:
        return os.getgid()


def revision():
    try:
        result = command(["/usr/bin/git", "-C", str(SOURCE), "ls-remote", "--heads", "origin", "refs/heads/master"], 5)
        return result.stdout.split()[0] if result.returncode == 0 and result.stdout.split() else ""
    except (OSError, subprocess.TimeoutExpired):
        return ""


def active_worker():
    try:
        return command(["/usr/bin/systemctl", "is-active", WORKER_UNIT]).stdout.strip() in ("active", "activating", "reloading")
    except (OSError, subprocess.TimeoutExpired):
        return False


def within_startup_grace(value):
    raw = value.get("startedAt")
    try:
        started = datetime.datetime.fromisoformat(raw).timestamp()
        return time.time() - started < 60
    except (TypeError, ValueError, OverflowError):
        return False


def status_document():
    value = read_state()
    process_active = active_worker()
    if not process_active and value.get("phase") in ("queued", "running") and not within_startup_grace(value):
        value.update(
            phase="failed",
            finishedAt=now(),
            error="Deployment worker stopped before recording completion.",
        )
        history = value.get("history", [])
        history.append({key: value.get(key) for key in ("id", "action", "phase", "commit", "startedAt", "finishedAt", "error")})
        value["history"] = history[-30:]
        write_state(value)
    current_link = ROOT / "current"
    current = ""
    try:
        current = (current_link.resolve() / ".release-revision").read_text().strip()
    except OSError:
        pass
    disk = shutil.disk_usage(ROOT)
    try:
        logs = LOG_FILE.read_bytes()[-64 * 1024 :].decode(errors="replace").splitlines()[-160:]
    except OSError:
        logs = []
    try:
        health = command(["/usr/bin/curl", "-fsS", "--max-time", "3", "http://127.0.0.1:3100/"], 4).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        health = False
    phase = value.get("phase", "idle")
    active = phase in ("queued", "running") and (process_active or within_startup_grace(value))
    return {
        "currentCommit": current,
        "latestCommit": revision(),
        "active": active,
        "phase": phase if active else ("idle" if phase in ("queued", "running") else phase),
        "lastSuccess": value.get("lastSuccess"),
        "history": value.get("history", [])[-30:],
        "log": logs,
        "disk": {"availableBytes": disk.free, "totalBytes": disk.total},
        "serviceHealth": health,
        "operation": {key: value.get(key) for key in ("id", "action", "phase", "startedAt", "finishedAt", "result", "error")},
    }


def request(action):
    if action == "status":
        print(json.dumps(status_document()))
        return 0
    if action not in ("deploy", "rollback"):
        print(json.dumps({"error": "Unsupported operation."}))
        return 2
    CONTROL_LOCK.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
    with CONTROL_LOCK.open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(json.dumps({"error": "A deployment operation is already in progress."}))
            return 3
        state = read_state()
        if active_worker():
            print(json.dumps({"error": "A deployment operation is already in progress."}))
            return 3
        if state.get("phase") in ("queued", "running") and within_startup_grace(state):
            print(json.dumps({"error": "A deployment operation is being queued; try again shortly."}))
            return 3
        if state.get("phase") in ("queued", "running"):
            state.update(
                phase="failed",
                finishedAt=now(),
                error="Deployment worker stopped before recording completion.",
            )
            write_state(state)
            print(json.dumps({"error": "The prior deployment worker stopped; refresh and review its status first."}))
            return 4
        item = {
            "id": uuid.uuid4().hex,
            "action": action,
            "phase": "queued",
            "startedAt": now(),
            "finishedAt": None,
            "result": None,
            "error": None,
            "commit": revision() if action == "deploy" else "",
            "history": state.get("history", [])[-29:],
            "lastSuccess": state.get("lastSuccess"),
        }
        write_state(item)
        try:
            result = command(["/usr/bin/systemctl", "start", "--no-block", WORKER_UNIT])
        except (OSError, subprocess.TimeoutExpired) as error:
            item.update(phase="failed", finishedAt=now(), error=str(error)[:300])
            write_state(item)
            print(json.dumps({"error": "Could not start deployment worker."}))
            return 4
        if result.returncode:
            item.update(phase="failed", finishedAt=now(), error=result.stderr.strip()[:300])
            write_state(item)
            print(json.dumps({"error": "Could not start deployment worker."}))
            return 4
        for _ in range(20):
            if active_worker():
                break
            time.sleep(0.05)
        print(json.dumps(status_document()))
        return 0


def append_log(text):
    STATE_DIR.mkdir(mode=0o750, parents=True, exist_ok=True)
    try:
        if LOG_FILE.stat().st_size > 2 * 1024 * 1024:
            previous = LOG_FILE.read_text(errors="replace").splitlines()[-300:]
            LOG_FILE.write_text("\n".join(previous) + "\n")
    except OSError:
        pass
    with LOG_FILE.open("a") as stream:
        stream.write(f"[{now()}] {text}\n")
    os.chmod(LOG_FILE, 0o640)
    os.chown(LOG_FILE, 0, deployment_gid())


def trim_log():
    try:
        if LOG_FILE.stat().st_size <= 2 * 1024 * 1024:
            return
        previous = LOG_FILE.read_text(errors="replace").splitlines()[-300:]
        LOG_FILE.write_text("\n".join(previous) + "\n")
        os.chmod(LOG_FILE, 0o640)
        os.chown(LOG_FILE, 0, deployment_gid())
    except OSError:
        pass


def rollback():
    current_path = (ROOT / "current").resolve(strict=True)
    releases = ROOT / "releases"
    candidates = []
    for path in releases.iterdir():
        if not path.is_dir() or path.is_symlink() or path.resolve() == current_path:
            continue
        marker = path / ".release-revision"
        try:
            commit = marker.read_text().strip()
        except OSError:
            continue
        if len(commit) == 40 and all(character in "0123456789abcdef" for character in commit):
            candidates.append((path.stat().st_mtime_ns, path, commit))
    if not candidates:
        raise RuntimeError("No previous verified release is available.")
    _, target, commit = max(candidates)
    previous = os.readlink(ROOT / "current")
    temp = ROOT / "current.next"
    temp.unlink(missing_ok=True)
    temp.symlink_to(target)
    os.replace(temp, ROOT / "current")
    try:
        result = command(["/usr/bin/systemctl", "restart", "carter-games-production.service"], 60)
        if result.returncode:
            raise RuntimeError("Application service failed to restart.")
        for _ in range(30):
            if command(["/usr/bin/curl", "-fsS", "--max-time", "2", "http://127.0.0.1:3100/"], 3).returncode == 0:
                return commit
            time.sleep(1)
        raise RuntimeError("Previous release did not pass the health check.")
    except Exception:
        temp.unlink(missing_ok=True)
        temp.symlink_to(previous)
        os.replace(temp, ROOT / "current")
        command(["/usr/bin/systemctl", "restart", "carter-games-production.service"], 60)
        raise


def worker():
    state = read_state()
    if state.get("phase") != "queued" or state.get("action") not in ("deploy", "rollback"):
        return 2
    action = state["action"]
    state.update(phase="running", startedAt=now())
    write_state(state)
    trim_log()
    append_log(f"Starting {action} operation {state['id']}.")
    try:
        if action == "deploy":
            with LOG_FILE.open("a") as log:
                result = subprocess.run([UPDATER], stdout=log, stderr=subprocess.STDOUT, check=False)
            if result.returncode:
                raise RuntimeError(f"Updater exited with status {result.returncode}.")
            commit = (ROOT / "current").resolve().joinpath(".release-revision").read_text().strip()
        else:
            lock_path = ROOT / "update.lock"
            with lock_path.open("a") as update_lock:
                try:
                    fcntl.flock(update_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError as error:
                    raise RuntimeError("Another deployment owns the update lock.") from error
                commit = rollback()
        state.update(phase="succeeded", result={"commit": commit}, error=None)
        state["lastSuccess"] = now()
        append_log(f"{action.capitalize()} completed at {commit}.")
    except Exception as error:
        state.update(phase="failed", error=str(error)[:500])
        append_log(f"{action.capitalize()} failed: {str(error)[:500]}")
    state["finishedAt"] = now()
    entry = {key: state.get(key) for key in ("id", "action", "phase", "commit", "startedAt", "finishedAt", "error")}
    state["history"] = (state.get("history", []) + [entry])[-30:]
    write_state(state)
    return 0 if state["phase"] == "succeeded" else 1


def socket_request(connection):
    raw = bytearray()
    while len(raw) <= 512:
        chunk = connection.recv(513 - len(raw))
        if not chunk:
            break
        raw.extend(chunk)
    if len(raw) > 512:
        connection.sendall(b'{"error":"Request exceeded the size limit."}\n')
        return 2
    try:
        message = json.loads(raw)
    except (UnicodeDecodeError, ValueError):
        connection.sendall(b'{"error":"Invalid deployment request."}\n')
        return 2
    if not isinstance(message, dict) or set(message) != {"action"} or not isinstance(message["action"], str):
        connection.sendall(b'{"error":"Invalid deployment request."}\n')
        return 2
    output = io.StringIO()
    with contextlib.redirect_stdout(output):
        result = request(message["action"])
    connection.sendall((output.getvalue().strip() + "\n").encode())
    return result


def server():
    if int(os.environ.get("LISTEN_PID", "0")) != os.getpid() or int(os.environ.get("LISTEN_FDS", "0")) != 1:
        print("Expected one systemd-activated control socket.", file=sys.stderr)
        return 2
    listener = socket.socket(fileno=3)
    while True:
        connection, _ = listener.accept()
        with connection:
            connection.settimeout(10)
            try:
                socket_request(connection)
            except (OSError, TimeoutError):
                continue


if __name__ == "__main__":
    if os.geteuid() != 0:
        print("Deployment control is restricted to the configured administrator worker.", file=sys.stderr)
        sys.exit(1)
    if len(sys.argv) == 2 and sys.argv[1] == "server":
        sys.exit(server())
    if len(sys.argv) == 3 and sys.argv[1:] == ["worker", "run"]:
        sys.exit(worker())
    if len(sys.argv) != 2:
        print("Unsupported operation.", file=sys.stderr)
        sys.exit(2)
    sys.exit(request(sys.argv[1]))
