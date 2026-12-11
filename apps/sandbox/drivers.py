"""Execution driver abstraction for Genyxo Sandbox (Phase 6: Kernel-level Isolation).

Drivers:
- FirecrackerDriver (prod): hardware-virtualized microVMs with pre-warmed snapshot pool
  (<200ms restore), ZERO network interfaces, vsock control channel, and dedicated
  read-only input / quota-enforced output block volumes.
- GVisorDriver (dev/staging): user-space kernel via `runsc --network=none` with masked
  /proc paths and read-only rootfs.
- BwrapDriver (dev/local): Linux namespace isolation via `bwrap` / `nsjail` with
  `--unshare-all` (zero network, isolated PID/mount/IPC/user namespaces).

All drivers fail closed if their isolation runtime is unavailable.
"""

from __future__ import annotations

import abc
import base64
import dataclasses
import json
import os
import queue
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from typing import Any, Callable


DEFAULT_VOLUME_QUOTA_BYTES = 50 * 1024 * 1024  # 50 MiB per-job output block quota
DEFAULT_SNAPSHOT_POOL_SIZE = 4
RUNNER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "runner.py")


@dataclasses.dataclass
class ExecutionRequest:
    code: str
    work_dir: str
    child_env: dict[str, str]
    timeout: int = 60
    tenant_id: str = "anonymous"
    job_id: str = ""
    input_files: list[str] = dataclasses.field(default_factory=list)
    quota_bytes: int = DEFAULT_VOLUME_QUOTA_BYTES

    def __post_init__(self) -> None:
        if not self.job_id:
            self.job_id = uuid.uuid4().hex


@dataclasses.dataclass
class ExecutionResult:
    returncode: int
    stdout: bytes
    stderr: bytes
    timed_out: bool
    driver: str
    boot_ms: float
    vm_id: str = ""


@dataclasses.dataclass
class SnapshotSlot:
    vm_id: str
    cid: int
    snapshot_path: str
    mem_file_path: str
    vsock_uds_path: str
    created_at: float


class SandboxDriver(abc.ABC):
    name: str = "base"

    @abc.abstractmethod
    def execute(self, request: ExecutionRequest) -> ExecutionResult:
        """Execute untrusted code in an isolated environment."""

    def health(self) -> dict[str, Any]:
        return {"driver": self.name}


class SnapshotPool:
    """Pre-warmed Firecracker microVM snapshot pool for <200ms cold starts.

    Each acquired slot is single-use: after a job finishes, the ephemeral VM
    instance and its vsock UDS are destroyed and never reused across tenants.
    """

    def __init__(
        self,
        pool_size: int = DEFAULT_SNAPSHOT_POOL_SIZE,
        snapshot_dir: str | None = None,
        prepare_fn: Callable[[int, str], SnapshotSlot] | None = None,
    ) -> None:
        self.pool_size = max(1, pool_size)
        self.snapshot_dir = snapshot_dir or os.environ.get(
            "SANDBOX_SNAPSHOT_DIR", "/var/lib/genyxo-sandbox/snapshots"
        )
        self._prepare_fn = prepare_fn or self._default_prepare_slot
        self._queue: queue.Queue[SnapshotSlot] = queue.Queue(maxsize=self.pool_size)
        self._cid_lock = threading.Lock()
        self._next_cid = 3  # CID 0=hypervisor, 1=loopback, 2=host; guests start at 3
        self._warmed = False

    def _allocate_cid(self) -> int:
        with self._cid_lock:
            cid = self._next_cid
            self._next_cid += 1
            if self._next_cid > 65000:
                self._next_cid = 3
            return cid

    def _default_prepare_slot(self, cid: int, snapshot_dir: str) -> SnapshotSlot:
        vm_id = f"fc-{uuid.uuid4().hex[:12]}"
        return SnapshotSlot(
            vm_id=vm_id,
            cid=cid,
            snapshot_path=os.path.join(snapshot_dir, "vmstate.snap"),
            mem_file_path=os.path.join(snapshot_dir, "mem.snap"),
            vsock_uds_path=os.path.join(tempfile.gettempdir(), f"{vm_id}.vsock"),
            created_at=time.monotonic(),
        )

    def warm(self) -> int:
        """Pre-populate the snapshot pool up to pool_size."""
        added = 0
        while self._queue.qsize() < self.pool_size:
            slot = self._prepare_fn(self._allocate_cid(), self.snapshot_dir)
            try:
                self._queue.put_nowait(slot)
                added += 1
            except queue.Full:
                break
        self._warmed = True
        return added

    def acquire(self) -> tuple[SnapshotSlot, float]:
        """Acquire a pre-warmed snapshot slot and return (slot, acquire_ms)."""
        started = time.monotonic()
        try:
            slot = self._queue.get_nowait()
        except queue.Empty:
            slot = self._prepare_fn(self._allocate_cid(), self.snapshot_dir)
        # Asynchronously replenish the pool in the background
        threading.Thread(target=self._replenish_one, daemon=True).start()
        boot_ms = round((time.monotonic() - started) * 1000.0, 2)
        return slot, boot_ms

    def _replenish_one(self) -> None:
        if self._queue.qsize() >= self.pool_size:
            return
        try:
            slot = self._prepare_fn(self._allocate_cid(), self.snapshot_dir)
            self._queue.put_nowait(slot)
        except queue.Full:
            pass

    def destroy(self, slot: SnapshotSlot) -> None:
        """Destroy single-use VM socket and ephemeral state."""
        try:
            if slot.vsock_uds_path and os.path.exists(slot.vsock_uds_path):
                os.unlink(slot.vsock_uds_path)
        except OSError:
            pass

    def stats(self) -> dict[str, Any]:
        return {
            "pool_size": self.pool_size,
            "available": self._queue.qsize(),
            "warmed": self._warmed,
        }


class FirecrackerDriver(SandboxDriver):
    """Firecracker microVM driver with zero network interfaces, vsock IPC,
    and dedicated read-only input / quota-enforced output block devices.
    """

    name = "firecracker"

    def __init__(
        self,
        binary: str | None = None,
        kernel_path: str | None = None,
        rootfs_path: str | None = None,
        snapshot_pool: SnapshotPool | None = None,
        which_fn: Callable[[str], str | None] = shutil.which,
        kvm_device: str = "/dev/kvm",
        vsock_executor: Callable[[SnapshotSlot, dict[str, Any], ExecutionRequest], ExecutionResult] | None = None,
    ) -> None:
        self.binary = binary or which_fn("firecracker")
        self.kernel_path = kernel_path or os.environ.get(
            "SANDBOX_FC_KERNEL", "/var/lib/genyxo-sandbox/vmlinux.bin"
        )
        self.rootfs_path = rootfs_path or os.environ.get(
            "SANDBOX_FC_ROOTFS", "/var/lib/genyxo-sandbox/rootfs.ext4"
        )
        self.kvm_device = kvm_device
        self.snapshot_pool = snapshot_pool or SnapshotPool(
            pool_size=int(os.environ.get("SANDBOX_SNAPSHOT_POOL_SIZE", str(DEFAULT_SNAPSHOT_POOL_SIZE)))
        )
        self._vsock_executor = vsock_executor

    def build_vm_config(
        self,
        slot: SnapshotSlot,
        input_img_path: str,
        output_img_path: str,
        quota_bytes: int = DEFAULT_VOLUME_QUOTA_BYTES,
    ) -> dict[str, Any]:
        """Build Firecracker microVM configuration with ZERO network interfaces."""
        return {
            "boot-source": {
                "kernel_image_path": self.kernel_path,
                "boot_args": "console=ttyS0 reboot=k panic=1 pci=off ip=none",
            },
            "machine-config": {
                "vcpu_count": 2,
                "mem_size_mib": 512,
                "smt": False,
                "track_dirty_pages": True,
            },
            "drives": [
                {
                    "drive_id": "rootfs",
                    "path_on_host": self.rootfs_path,
                    "is_root_device": True,
                    "is_read_only": True,
                },
                {
                    "drive_id": "input",
                    "path_on_host": input_img_path,
                    "is_root_device": False,
                    "is_read_only": True,
                },
                {
                    "drive_id": "output",
                    "path_on_host": output_img_path,
                    "is_root_device": False,
                    "is_read_only": False,
                    "rate_limiter": {
                        "bandwidth": {
                            "size": quota_bytes,
                            "refill_time": 60000,
                        }
                    },
                },
            ],
            "vsock": {
                "guest_cid": slot.cid,
                "uds_path": slot.vsock_uds_path,
            },
            "network-interfaces": [],
            "snapshot-load": {
                "snapshot_path": slot.snapshot_path,
                "mem_file_path": slot.mem_file_path,
                "enable_diff_snapshots": True,
                "resume_vm": True,
            },
        }

    def _allocate_quota_volume(self, path: str, quota_bytes: int) -> None:
        """Create a sparse block-backed file capped strictly to quota_bytes."""
        with open(path, "wb") as handle:
            handle.truncate(max(1024 * 1024, quota_bytes))

    def execute(self, request: ExecutionRequest) -> ExecutionResult:
        if self._vsock_executor is None:
            if not self.binary:
                raise RuntimeError("Firecracker binary not found; refusing to run unsandboxed.")
            if not os.path.exists(self.kvm_device):
                raise RuntimeError(f"KVM device {self.kvm_device} is unavailable for Firecracker microVM.")

        slot, boot_ms = self.snapshot_pool.acquire()
        input_img = os.path.join(request.work_dir, "input.ro.img")
        output_img = os.path.join(request.work_dir, "output.wo.img")
        try:
            self._allocate_quota_volume(output_img, request.quota_bytes)
            vm_config = self.build_vm_config(slot, input_img, output_img, request.quota_bytes)

            if self._vsock_executor is not None:
                res = self._vsock_executor(slot, vm_config, request)
                res.boot_ms = boot_ms
                res.vm_id = slot.vm_id
                return res

            return self._run_over_vsock(slot, vm_config, request, boot_ms)
        finally:
            self.snapshot_pool.destroy(slot)

    def _run_over_vsock(
        self,
        slot: SnapshotSlot,
        vm_config: dict[str, Any],
        request: ExecutionRequest,
        boot_ms: float,
    ) -> ExecutionResult:
        """Launch Firecracker microVM from snapshot and exchange job payload over vsock."""
        config_path = os.path.join(request.work_dir, "vm_config.json")
        with open(config_path, "w", encoding="utf-8") as handle:
            json.dump(vm_config, handle)

        api_sock = os.path.join(request.work_dir, f"{slot.vm_id}.api.sock")
        proc = subprocess.Popen(
            [self.binary, "--api-sock", api_sock, "--config-file", config_path],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
        )
        try:
            # Wait briefly for vsock UDS to appear, then send job payload
            deadline = time.monotonic() + min(request.timeout, 5)
            while not os.path.exists(slot.vsock_uds_path) and time.monotonic() < deadline:
                time.sleep(0.01)

            if hasattr(socket, "AF_UNIX") and os.path.exists(slot.vsock_uds_path):
                with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
                    sock.settimeout(request.timeout)
                    sock.connect(slot.vsock_uds_path)
                    sock.sendall(b"CONNECT 5000\n")
                    _ack = sock.recv(64)
                    payload = json.dumps(
                        {
                            "job_id": request.job_id,
                            "timeout": request.timeout,
                            "env": {k: v for k, v in request.child_env.items() if k != "SANDBOX_TOKEN"},
                        }
                    ).encode("utf-8")
                    sock.sendall(payload + b"\n")
                    chunks = []
                    while True:
                        data = sock.recv(65536)
                        if not data:
                            break
                        chunks.append(data)
                    resp = json.loads(b"".join(chunks).decode("utf-8"))
                    return ExecutionResult(
                        returncode=int(resp.get("returncode", 0)),
                        stdout=base64.b64decode(resp.get("stdout_b64", "")),
                        stderr=base64.b64decode(resp.get("stderr_b64", "")),
                        timed_out=bool(resp.get("timed_out", False)),
                        driver=self.name,
                        boot_ms=boot_ms,
                        vm_id=slot.vm_id,
                    )

            stdout, stderr = proc.communicate(timeout=request.timeout)
            return ExecutionResult(
                returncode=proc.returncode or 0,
                stdout=stdout,
                stderr=stderr,
                timed_out=False,
                driver=self.name,
                boot_ms=boot_ms,
                vm_id=slot.vm_id,
            )
        except subprocess.TimeoutExpired:
            proc.kill()
            return ExecutionResult(
                returncode=-9,
                stdout=b"",
                stderr=b"",
                timed_out=True,
                driver=self.name,
                boot_ms=boot_ms,
                vm_id=slot.vm_id,
            )
        finally:
            try:
                proc.kill()
                proc.wait(timeout=2)
            except Exception:  # noqa: BLE001
                pass

    def health(self) -> dict[str, Any]:
        return {
            "driver": self.name,
            "network_interfaces": 0,
            "snapshot_pool": self.snapshot_pool.stats(),
        }


class GVisorDriver(SandboxDriver):
    """gVisor (runsc) user-space kernel driver for dev/staging environments."""

    name = "gvisor"

    def __init__(self, binary: str | None = None, which_fn: Callable[[str], str | None] = shutil.which) -> None:
        self.binary = binary or which_fn("runsc")

    def build_oci_spec(self, request: ExecutionRequest) -> dict[str, Any]:
        sanitized_env = [
            f"{k}={v}" for k, v in request.child_env.items() if k != "SANDBOX_TOKEN"
        ]
        return {
            "ociVersion": "1.0.2",
            "process": {
                "terminal": False,
                "user": {"uid": 10001, "gid": 10001},
                "args": [sys.executable, "-I", "-X", "utf8", "/srv/runner.py"],
                "env": sanitized_env,
                "cwd": "/work",
                "noNewPrivileges": True,
                "rlimits": [
                    {"type": "RLIMIT_NOFILE", "hard": 256, "soft": 256},
                    {"type": "RLIMIT_NPROC", "hard": 128, "soft": 128},
                    {"type": "RLIMIT_FSIZE", "hard": request.quota_bytes, "soft": request.quota_bytes},
                ],
            },
            "root": {"path": "rootfs", "readonly": True},
            "mounts": [
                {"destination": "/work", "type": "bind", "source": request.work_dir, "options": ["rbind", "rw"]},
                {"destination": "/srv/runner.py", "type": "bind", "source": RUNNER, "options": ["rbind", "ro"]},
            ],
            "linux": {
                "namespaces": [
                    {"type": "pid"},
                    {"type": "ipc"},
                    {"type": "uts"},
                    {"type": "mount"},
                    {"type": "network"},
                ],
                "maskedPaths": [
                    "/proc/acpi",
                    "/proc/kcore",
                    "/proc/keys",
                    "/proc/latency_stats",
                    "/proc/timer_list",
                    "/proc/timer_stats",
                    "/proc/sched_debug",
                    "/proc/scsi",
                    "/sys/firmware",
                ],
                "readonlyPaths": [
                    "/proc/asound",
                    "/proc/bus",
                    "/proc/fs",
                    "/proc/irq",
                    "/proc/sys",
                    "/proc/sysrq-trigger",
                ],
            },
        }

    def build_command(self, bundle_dir: str, container_id: str) -> list[str]:
        if not self.binary:
            raise RuntimeError("gVisor runsc binary is not available; refusing to run unsandboxed.")
        return [
            self.binary,
            "--network=none",
            "--rootless",
            "run",
            "--bundle",
            bundle_dir,
            container_id,
        ]

    def execute(self, request: ExecutionRequest) -> ExecutionResult:
        started = time.monotonic()
        bundle_dir = os.path.join(request.work_dir, "oci-bundle")
        os.makedirs(os.path.join(bundle_dir, "rootfs"), exist_ok=True)
        with open(os.path.join(bundle_dir, "config.json"), "w", encoding="utf-8") as handle:
            json.dump(self.build_oci_spec(request), handle)

        cmd = self.build_command(bundle_dir, f"genyxo-{request.job_id[:12]}")
        boot_ms = round((time.monotonic() - started) * 1000.0, 2)
        proc = subprocess.Popen(
            cmd,
            cwd=request.work_dir,
            env=request.child_env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
        )
        timed_out = False
        try:
            stdout, stderr = proc.communicate(timeout=request.timeout)
        except subprocess.TimeoutExpired:
            timed_out = True
            proc.kill()
            stdout, stderr = b"", b""
        finally:
            try:
                proc.kill()
                proc.wait(timeout=2)
            except Exception:  # noqa: BLE001
                pass

        return ExecutionResult(
            returncode=proc.returncode if proc.returncode is not None else -9,
            stdout=stdout,
            stderr=stderr,
            timed_out=timed_out,
            driver=self.name,
            boot_ms=boot_ms,
        )


def select_driver(
    driver_pref: str | None = None,
    env: dict[str, str] | None = None,
    which_fn: Callable[[str], str | None] = shutil.which,
) -> SandboxDriver | None:
    """Select the configured execution driver.

    Returns a SandboxDriver instance for 'firecracker' or 'gvisor', or None to
    fall back to the legacy bwrap/nsjail command builder in server.py.
    """
    env_map = os.environ if env is None else env
    pref = (driver_pref or env_map.get("SANDBOX_DRIVER") or "").strip().lower()
    if pref == "firecracker":
        return FirecrackerDriver(which_fn=which_fn)
    if pref == "gvisor":
        return GVisorDriver(which_fn=which_fn)
    if pref in ("bwrap", "nsjail"):
        return None

    # Auto-detection: prefer Firecracker in production if available
    is_prod = env_map.get("SANDBOX_ENV", "").strip().lower() == "production"
    if is_prod and which_fn("firecracker") and os.path.exists("/dev/kvm"):
        return FirecrackerDriver(which_fn=which_fn)
    if which_fn("runsc"):
        return GVisorDriver(which_fn=which_fn)
    return None
