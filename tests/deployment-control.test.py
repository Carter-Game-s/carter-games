import contextlib
import importlib.util
import io
import pathlib
import socket
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

MODULE_PATH = pathlib.Path(__file__).parents[1] / "infra/production/carter-games-deploy-control.py"
SPEC = importlib.util.spec_from_file_location("carter_deploy_control", MODULE_PATH)
CONTROL = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CONTROL)


class DeploymentControlTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = pathlib.Path(self.temp.name)
        CONTROL.ROOT = root
        CONTROL.SOURCE = root / "source"
        CONTROL.STATE_DIR = root / "state"
        CONTROL.STATE_FILE = CONTROL.STATE_DIR / "state.json"
        CONTROL.LOG_FILE = CONTROL.STATE_DIR / "worker.log"
        CONTROL.CONTROL_LOCK = root / "run/deploy.lock"

    def tearDown(self):
        self.temp.cleanup()

    def release(self, name, revision):
        path = CONTROL.ROOT / "releases" / name
        path.mkdir(parents=True)
        (path / ".release-revision").write_text(revision)
        return path

    def test_control_rejects_non_allowlisted_operations(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            code = CONTROL.request("shell")
        self.assertEqual(code, 2)
        self.assertIn("Unsupported operation", output.getvalue())
        self.assertFalse(CONTROL.STATE_FILE.exists())

    def test_private_socket_accepts_only_action_field_and_bounds_input(self):
        server, client = socket.socketpair()
        with server, client:
            client.sendall(b'{"action":"shell","command":"bad"}')
            client.shutdown(socket.SHUT_WR)
            code = CONTROL.socket_request(server)
            self.assertEqual(code, 2)
            self.assertIn("Invalid deployment request", client.recv(1024).decode())

        server, client = socket.socketpair()
        with server, client:
            client.sendall(b"x" * 513)
            client.shutdown(socket.SHUT_WR)
            code = CONTROL.socket_request(server)
            self.assertEqual(code, 2)
            self.assertIn("size limit", client.recv(1024).decode())

    def test_rollback_uses_previous_verified_release_and_checks_health(self):
        current = self.release("current", "a" * 40)
        previous = self.release("previous", "b" * 40)
        (CONTROL.ROOT / "current").symlink_to(current)
        with patch.object(
            CONTROL,
            "command",
            return_value=SimpleNamespace(returncode=0, stdout="", stderr=""),
        ):
            self.assertEqual(CONTROL.rollback(), "b" * 40)
        self.assertEqual((CONTROL.ROOT / "current").resolve(), previous)

    def test_rollback_restores_current_release_when_health_check_fails(self):
        current = self.release("current", "a" * 40)
        previous = self.release("previous", "b" * 40)
        (CONTROL.ROOT / "current").symlink_to(current)
        def unhealthy(args, timeout=5):
            return SimpleNamespace(
                returncode=0 if args[1] == "restart" else 1,
                stdout="",
                stderr="",
            )

        with patch.object(CONTROL, "command", side_effect=unhealthy), patch.object(CONTROL.time, "sleep"):
            with self.assertRaisesRegex(RuntimeError, "health check"):
                CONTROL.rollback()
        self.assertEqual((CONTROL.ROOT / "current").resolve(), current)


if __name__ == "__main__":
    unittest.main()
