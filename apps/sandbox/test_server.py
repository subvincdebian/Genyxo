import base64
import os
import signal
import tempfile
import unittest
from unittest import mock

import server


class SandboxHardeningTests(unittest.TestCase):
    def test_build_sandbox_command_bwrap_namespaces(self):
        env = server.build_child_env("/work")
        cmd = server.build_sandbox_command(
            "/tmp/run-123",
            30,
            env,
            isolator="bwrap",
            which_fn=lambda name: "/usr/bin/bwrap" if name == "bwrap" else None,
        )
        self.assertEqual(cmd[0], "/usr/bin/bwrap")
        self.assertIn("--unshare-all", cmd)
        self.assertIn("--die-with-parent", cmd)
        self.assertIn("--clearenv", cmd)
        self.assertIn("--bind", cmd)
        self.assertIn("/tmp/run-123", cmd)
        self.assertIn("/work", cmd)
        self.assertIn("--proc", cmd)
        self.assertIn("-I", cmd)
        self.assertNotIn("SANDBOX_TOKEN", " ".join(cmd))

    def test_build_sandbox_command_nsjail_namespaces(self):
        env = server.build_child_env("/work")
        cmd = server.build_sandbox_command(
            "/tmp/run-456",
            45,
            env,
            isolator="nsjail",
            which_fn=lambda name: "/usr/bin/nsjail" if name == "nsjail" else None,
        )
        self.assertEqual(cmd[0], "/usr/bin/nsjail")
        self.assertIn("--time_limit", cmd)
        self.assertIn("45", cmd)
        self.assertIn("/tmp/run-456:/work", cmd)
        self.assertNotIn("SANDBOX_TOKEN", " ".join(cmd))

    def test_build_sandbox_command_fails_closed_when_missing(self):
        env = server.build_child_env("/work")
        with self.assertRaises(RuntimeError):
            server.build_sandbox_command("/tmp/run-789", 30, env, which_fn=lambda _name: None)

    def test_strip_sensitive_env_removes_sandbox_token(self):
        fake_env = {"SANDBOX_TOKEN": "super-secret", "PATH": "/usr/bin"}
        server.strip_sensitive_env(fake_env)
        self.assertNotIn("SANDBOX_TOKEN", fake_env)
        self.assertIn("PATH", fake_env)

        child_env = server.build_child_env("/work")
        self.assertNotIn("SANDBOX_TOKEN", child_env)

    def test_read_outputs_reads_regular_file_and_rejects_hardlink(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = os.path.join(tmp, "output")
            os.makedirs(out_dir)

            # Normal regular file (st_nlink == 1)
            normal_path = os.path.join(out_dir, "report.txt")
            with open(normal_path, "wb") as f:
                f.write(b"hello world")

            # Hardlink to a secret file outside output/ (st_nlink == 2)
            secret_path = os.path.join(tmp, "secret.txt")
            with open(secret_path, "wb") as f:
                f.write(b"TOP_SECRET")
            hardlink_path = os.path.join(out_dir, "stolen.txt")
            os.link(secret_path, hardlink_path)

            # Subdirectory (non-regular)
            os.makedirs(os.path.join(out_dir, "subdir"))

            outputs = server.read_outputs(out_dir)
            names = [item["name"] for item in outputs]
            self.assertEqual(names, ["report.txt"])
            self.assertEqual(base64.b64decode(outputs[0]["data"]), b"hello world")

    def test_kill_process_tree_writes_cgroup_kill_and_calls_killpg(self):
        with tempfile.TemporaryDirectory() as cg_dir:
            kill_path = os.path.join(cg_dir, "cgroup.kill")
            fake_proc = mock.MagicMock()
            fake_proc.pid = 42424

            with mock.patch.object(os, "killpg", create=True) as mock_killpg:
                server.kill_process_tree(fake_proc, cgroup_path=cg_dir)
                mock_killpg.assert_called_once_with(42424, getattr(signal, "SIGKILL", 9))

            fake_proc.kill.assert_called_once()
            fake_proc.wait.assert_called_once()
            with open(kill_path, "r", encoding="ascii") as f:
                self.assertEqual(f.read(), "1")

    def run_code(self, code: str, timeout: int = 10) -> dict:
        command = [server.sys.executable, "-I", "main.py"]
        with mock.patch.object(server, "build_sandbox_command", return_value=command):
            return server.run({"code": code, "timeout": timeout})

    def test_run_keeps_the_token_away_and_always_ends_the_process(self):
        os.environ["SANDBOX_TOKEN"] = "leaked-token"
        with mock.patch.object(server, "kill_process_tree", wraps=server.kill_process_tree) as kill:
            result = self.run_code("print('ok')")
        self.assertTrue(result["ok"])
        self.assertEqual(result["stdout"].strip(), "ok")
        self.assertNotIn("SANDBOX_TOKEN", os.environ)
        kill.assert_called_once()

    def test_endless_printing_is_stopped_early(self):
        result = self.run_code("while True: print('a' * 10000)", timeout=30)
        self.assertIn("printed too much", result["error"])
        self.assertLess(result["seconds"], 15)
        self.assertLess(len(result["stdout"]), server.MAX_STREAM + 200)

    def test_filling_the_folder_is_stopped(self):
        code = (
            "import time\n"
            "for n in range(400):\n"
            "    open(f'output/{n}', 'wb').write(b'x' * 1024 * 1024)\n"
            "    time.sleep(0.02)\n"
        )
        with mock.patch.object(server, "VOLUME_QUOTA_BYTES", 5 * 1024 * 1024):
            result = self.run_code(code, timeout=30)
        self.assertIn("too many files", result["error"])

    def test_a_long_run_is_stopped(self):
        result = self.run_code("import time; time.sleep(60)", timeout=5)
        self.assertIn("longer than 5 seconds", result["error"])

    def test_names_cannot_leave_the_folder(self):
        self.assertEqual(server.safe_name("../../etc/passwd"), "passwd")
        self.assertEqual(server.safe_name("/proc/1/environ"), "environ")
        self.assertNotIn("..", server.safe_name(".."))
        self.assertNotIn("\x00", server.safe_name("evil\x00.txt"))


if __name__ == "__main__":
    unittest.main()
