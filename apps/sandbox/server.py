"""Genyxo code sandbox.

Runs untrusted Python from chat models in an isolated throwaway directory and
returns stdout, errors, charts and files. Safety comes in layers:
- bubblewrap (bwrap) or nsjail isolates every run in dedicated PID/net/mount/IPC/user
  namespaces (fails closed if no isolator binary is available);
- SANDBOX_TOKEN is popped from os.environ on startup and never passed to children;
- output/ collection verifies regular files with st_nlink == 1 (rejecting symlinks
  and hardlinks) using O_NOFOLLOW + dir_fd where supported by the OS;
- process trees are terminated unconditionally in finally via cgroup.kill + SIGKILL.
"""

import base64
import hmac
import json
import mimetypes
import os
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from drivers import (
    DEFAULT_VOLUME_QUOTA_BYTES,
    ExecutionRequest,
    FirecrackerDriver,
    GVisorDriver,
    SandboxDriver,
    select_driver,
)

TOKEN = os.environ.get("SANDBOX_TOKEN", "")
PORT = int(os.environ.get("PORT", "8080"))
MAX_BODY = 60 * 1024 * 1024
MAX_INPUT_FILES = 20
MAX_OUTPUT_FILES = 12
MAX_OUTPUT_BYTES = 30 * 1024 * 1024
MAX_STREAM = 20_000
RUNNER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "runner.py")
SLOTS = max(1, int(os.environ.get("SANDBOX_CONCURRENCY", "4")))
ISOLATOR_PREF = os.environ.get("SANDBOX_ISOLATOR", "").strip().lower() or None
VOLUME_QUOTA_BYTES = int(os.environ.get("SANDBOX_VOLUME_QUOTA_BYTES", str(DEFAULT_VOLUME_QUOTA_BYTES)))
_active_driver: SandboxDriver | None = None
_slots = threading.BoundedSemaphore(SLOTS)
_busy_lock = threading.Lock()
_busy = 0


def get_active_driver() -> SandboxDriver | None:
    global _active_driver
    if _active_driver is None:
        _active_driver = select_driver()
        if isinstance(_active_driver, FirecrackerDriver):
            _active_driver.snapshot_pool.warm()
    return _active_driver


def strip_sensitive_env(env_map: dict | None = None) -> None:
    target = os.environ if env_map is None else env_map
    target.pop("SANDBOX_TOKEN", None)


strip_sensitive_env(os.environ)


def safe_name(name: str) -> str:
    base = os.path.basename(str(name or "file")).strip().replace("\x00", "")
    base = re.sub(r"[^\w.\- ()\[\]]+", "_", base, flags=re.UNICODE).strip(". ")
    return (base or "file")[:120]


def clip(text: bytes) -> str:
    value = text.decode("utf-8", errors="replace")
    if len(value) > MAX_STREAM:
        half = MAX_STREAM // 2
        value = f"{value[:half]}\n… [{len(value) - MAX_STREAM} characters cut] …\n{value[-half:]}"
    return value


def build_child_env(work_dir: str, timeout: int = 60) -> dict[str, str]:
    tmp_dir = f"{work_dir.rstrip('/')}/tmp"
    return {
        "HOME": work_dir,
        "TMPDIR": tmp_dir,
        "TEMP": tmp_dir,
        "TMP": tmp_dir,
        "SANDBOX_CPU_SECONDS": str(timeout),
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "MPLBACKEND": "Agg",
        "MPLCONFIGDIR": "/opt/mpl",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONIOENCODING": "utf-8",
        "OPENBLAS_NUM_THREADS": "2",
        "OMP_NUM_THREADS": "2",
    }


def build_sandbox_command(
    work_host_dir: str,
    timeout: int,
    child_env: dict[str, str],
    isolator: str | None = None,
    which_fn=shutil.which,
) -> list[str]:
    sanitized_env = {k: str(v) for k, v in child_env.items() if k != "SANDBOX_TOKEN"}
    candidates = [isolator] if isolator else ([ISOLATOR_PREF] if ISOLATOR_PREF else ["bwrap", "nsjail"])

    for candidate in candidates:
        if not candidate:
            continue
        binary = which_fn(candidate)
        if not binary:
            continue
        if candidate == "bwrap":
            cmd = [
                binary,
                "--unshare-all",
                "--die-with-parent",
                "--new-session",
                "--clearenv",
                "--ro-bind", "/usr", "/usr",
                "--ro-bind-try", "/bin", "/bin",
                "--ro-bind-try", "/lib", "/lib",
                "--ro-bind-try", "/lib64", "/lib64",
                "--ro-bind-try", "/etc/alternatives", "/etc/alternatives",
                "--ro-bind-try", "/opt/mpl", "/opt/mpl",
                "--ro-bind", RUNNER, "/srv/runner.py",
                "--proc", "/proc",
                "--dev", "/dev",
                "--tmpfs", "/tmp",
                "--bind", work_host_dir, "/work",
                "--chdir", "/work",
            ]
            for key, value in sanitized_env.items():
                cmd.extend(["--setenv", key, value])
            cmd.extend(["--", sys.executable, "-I", "-X", "utf8", "/srv/runner.py"])
            return cmd

        if candidate == "nsjail":
            cmd = [
                binary,
                "--mode", "o",
                "--quiet",
                "--time_limit", str(timeout),
                "--rlimit_as", "2048",
                "--rlimit_fsize", "64",
                "--rlimit_nproc", "64",
                "--disable_proc",
                "--bindmount_ro", "/usr:/usr",
                "--bindmount_ro", f"{RUNNER}:/srv/runner.py",
                "--bindmount", f"{work_host_dir}:/work",
                "--cwd", "/work",
            ]
            for key, value in sanitized_env.items():
                cmd.extend(["--env", f"{key}={value}"])
            cmd.extend(["--", sys.executable, "-I", "-X", "utf8", "/srv/runner.py"])
            return cmd

    raise RuntimeError(
        "Sandbox isolator binary (bwrap or nsjail) is not available; refusing to run untrusted code unsandboxed."
    )


def read_outputs(out_dir: str) -> list[dict]:
    if not out_dir or os.path.islink(out_dir) or not os.path.isdir(out_dir):
        return []

    dir_flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
    use_dir_fd = hasattr(os, "O_DIRECTORY") and hasattr(os, "O_NOFOLLOW") and os.open in getattr(os, "supports_dir_fd", set())
    dir_fd = None
    entries: list[tuple[float, str, bytes]] = []
    total = 0

    try:
        if use_dir_fd:
            try:
                dir_fd = os.open(out_dir, dir_flags)
            except OSError:
                return []
            names = os.listdir(dir_fd)
        else:
            names = os.listdir(out_dir)

        collected_meta: list[tuple[float, str]] = []
        for name in names:
            if name in (".", "..") or os.sep in name or (os.altsep and os.altsep in name):
                continue
            try:
                st = os.lstat(name, dir_fd=dir_fd) if dir_fd is not None else os.lstat(os.path.join(out_dir, name))
            except OSError:
                continue
            if not stat.S_ISREG(st.st_mode) or stat.S_ISLNK(st.st_mode):
                continue
            if st.st_nlink != 1:
                continue
            collected_meta.append((st.st_mtime, name))

        collected_meta.sort(key=lambda item: (item[0], item[1]))

        file_flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
        for mtime, name in collected_meta:
            if len(entries) >= MAX_OUTPUT_FILES:
                break
            remaining = MAX_OUTPUT_BYTES - total
            if remaining <= 0:
                break
            fd = None
            try:
                if dir_fd is not None:
                    fd = os.open(name, file_flags, dir_fd=dir_fd)
                else:
                    full_path = os.path.join(out_dir, name)
                    if os.path.islink(full_path):
                        continue
                    fd = os.open(full_path, file_flags)
                st = os.fstat(fd)
                if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1:
                    continue
                if st.st_size > remaining:
                    continue
                with os.fdopen(fd, "rb", closefd=True) as handle:
                    fd = None
                    data = handle.read(remaining + 1)
                if len(data) > remaining:
                    continue
                total += len(data)
                entries.append((mtime, name, data))
            except OSError:
                continue
            finally:
                if fd is not None:
                    try:
                        os.close(fd)
                    except OSError:
                        pass
    finally:
        if dir_fd is not None:
            try:
                os.close(dir_fd)
            except OSError:
                pass

    return [
        {
            "name": safe_name(name),
            "mime": mimetypes.guess_type(name)[0] or "application/octet-stream",
            "size": len(data),
            "data": base64.b64encode(data).decode("ascii"),
        }
        for _mtime, name, data in entries
    ]


def kill_process_tree(process, cgroup_path: str | None = None) -> None:
    if cgroup_path:
        try:
            with open(os.path.join(cgroup_path, "cgroup.kill"), "w", encoding="ascii") as handle:
                handle.write("1")
        except OSError:
            pass
    sigkill = getattr(signal, "SIGKILL", 9)
    if hasattr(os, "killpg") and getattr(process, "pid", None):
        try:
            os.killpg(process.pid, sigkill)
        except (ProcessLookupError, PermissionError, OSError):
            pass
    try:
        process.kill()
    except OSError:
        pass
    try:
        process.wait(timeout=2)
    except Exception:  # noqa: BLE001
        pass


def run(payload: dict, driver: SandboxDriver | None = None) -> dict:
    strip_sensitive_env(os.environ)
    code = str(payload.get("code") or "")
    if not code.strip():
        return {"ok": False, "error": "No code to run"}
    if len(code) > 200_000:
        return {"ok": False, "error": "The code is too long"}
    timeout = max(5, min(int(payload.get("timeout") or 60), 120))
    tenant_id = str(payload.get("tenantId") or "anonymous")[:64]
    work = tempfile.mkdtemp(prefix="run-")
    try:
        os.chmod(work, 0o700)
        tmp_dir = os.path.join(work, "tmp")
        os.makedirs(os.path.join(work, "input"), mode=0o700)
        os.makedirs(os.path.join(work, "output"), mode=0o700)
        os.makedirs(tmp_dir, mode=0o700)
        names = []
        for item in (payload.get("files") or [])[:MAX_INPUT_FILES]:
            name = safe_name(item.get("name"))
            stem, ext = os.path.splitext(name)
            candidate, n = name, 2
            while candidate in names:
                candidate = f"{stem} ({n}){ext}"
                n += 1
            with open(os.path.join(work, "input", candidate), "wb") as handle:
                handle.write(base64.b64decode(item.get("data") or "", validate=False))
            names.append(candidate)
        with open(os.path.join(work, "main.py"), "w", encoding="utf-8") as handle:
            handle.write(code)

        child_env = build_child_env("/work", timeout=timeout)
        started = time.monotonic()
        active_driver = driver if driver is not None else get_active_driver()

        if active_driver is not None:
            req = ExecutionRequest(
                code=code,
                work_dir=work,
                child_env=child_env,
                timeout=timeout,
                tenant_id=tenant_id,
                input_files=names,
                quota_bytes=VOLUME_QUOTA_BYTES,
            )
            exec_result = active_driver.execute(req)
            timed_out = exec_result.timed_out
            stdout = exec_result.stdout
            stderr = exec_result.stderr
            returncode = exec_result.returncode
            driver_name = exec_result.driver
            boot_ms = exec_result.boot_ms
            vm_id = exec_result.vm_id
        else:
            cmd = build_sandbox_command(work, timeout, child_env)
            timed_out = False
            stdout = b""
            stderr = b""
            driver_name = os.path.basename(cmd[0]) if cmd else "bwrap"
            boot_ms = 0.0
            vm_id = ""
            process = subprocess.Popen(
                cmd,
                cwd=work,
                env=child_env,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                start_new_session=True,
            )
            try:
                try:
                    stdout, stderr = process.communicate(timeout=timeout)
                except subprocess.TimeoutExpired:
                    timed_out = True
                    kill_process_tree(process)
                    try:
                        stdout, stderr = process.communicate(timeout=2)
                    except Exception:  # noqa: BLE001
                        stdout, stderr = b"", b""
            finally:
                if not timed_out:
                    kill_process_tree(process)
            returncode = process.returncode

        elapsed = round(time.monotonic() - started, 2)
        outputs = read_outputs(os.path.join(work, "output"))

        error = None
        if timed_out:
            error = f"The code ran longer than {timeout} seconds and was stopped."
        elif returncode != 0:
            tail = clip(stderr).strip().splitlines()
            error = tail[-1] if tail else f"The code exited with status {returncode}."
            if returncode in (-9, 137) and not tail:
                error = "The code used too much memory or CPU time and was stopped."
        return {
            "ok": error is None,
            "stdout": clip(stdout),
            "stderr": clip(stderr),
            "error": error,
            "seconds": elapsed,
            "inputs": names,
            "files": outputs,
            "driver": driver_name,
            "bootMs": boot_ms,
            "vmId": vm_id,
        }
    finally:
        shutil.rmtree(work, ignore_errors=True)


class Handler(BaseHTTPRequestHandler):
    server_version = "GenyxoSandbox/1.0"
    timeout = 15

    def log_message(self, fmt, *args):  # Code and data never reach the logs.
        sys.stderr.write("%s %s\n" % (self.command, self.path))

    def reply(self, status: int, body: dict):
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            with _busy_lock:
                busy = _busy
            driver = get_active_driver()
            driver_health = driver.health() if driver else {"driver": ISOLATOR_PREF or "bwrap"}
            return self.reply(200, {"ok": True, "busy": busy, "slots": SLOTS, "isolation": driver_health})
        return self.reply(404, {"error": "Not found"})

    def do_POST(self):
        global _busy
        if self.path != "/run":
            return self.reply(404, {"error": "Not found"})
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return self.reply(401, {"error": "Unauthorized"})
        supplied = auth[len("Bearer "):].strip()
        if not TOKEN or not hmac.compare_digest(supplied, TOKEN):
            return self.reply(401, {"error": "Unauthorized"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return self.reply(400, {"error": "Invalid Content-Length"})
        if length <= 0 or length > MAX_BODY:
            return self.reply(413, {"error": "Request too large"})
        try:
            raw = self.rfile.read(length)
            payload = json.loads(raw or b"{}")
        except Exception:  # noqa: BLE001
            return self.reply(400, {"error": "Invalid JSON body"})
        if not _slots.acquire(blocking=False):
            return self.reply(503, {"error": "The sandbox is busy, try again in a moment"})
        with _busy_lock:
            _busy += 1
        try:
            return self.reply(200, run(payload))
        except Exception as error:  # noqa: BLE001 - report, never crash the server
            return self.reply(500, {"ok": False, "error": f"Sandbox error: {type(error).__name__}"})
        finally:
            with _busy_lock:
                _busy -= 1
            _slots.release()


if __name__ == "__main__":
    if not TOKEN:
        sys.stderr.write("SANDBOX_TOKEN is not set; every request will be refused\n")
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)

    def _handle_sigterm(_signum, _frame):
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _handle_sigterm)
    try:
        server.serve_forever()
    finally:
        server.server_close()
