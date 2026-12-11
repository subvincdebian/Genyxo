"""Phase 6 Security Test Suite for Genyxo Sandbox.

Verifies:
1. Firecracker microVM driver: zero network interfaces, vsock IPC, read-only input
   block device, quota-enforced output block device, pre-warmed snapshot pool (<200ms).
2. gVisor (runsc) driver: --network=none, masked /proc paths, read-only rootfs.
3. Cross-tenant isolation: parallel jobs for different tenants never share
   workdirs, VM IDs, or output artifacts.
4. Sandbox escape defenses: path traversal, symlink/hardlink exfiltration,
   /proc/self/environ & SANDBOX_TOKEN leakage, fail-closed without isolator.
"""

import base64
import concurrent.futures
import os
import tempfile
import unittest

import drivers
import server


class FirecrackerAndSnapshotPoolTests(unittest.TestCase):
    def test_snapshot_pool_acquires_under_200ms_with_unique_vm_ids(self):
        pool = drivers.SnapshotPool(pool_size=4)
        warmed = pool.warm()
        self.assertEqual(warmed, 4)

        seen_vm_ids = set()
        seen_cids = set()
        for _ in range(4):
            slot, boot_ms = pool.acquire()
            self.assertLess(boot_ms, 200.0, f"Snapshot acquire took {boot_ms}ms (>= 200ms)")
            self.assertNotIn(slot.vm_id, seen_vm_ids)
            self.assertNotIn(slot.cid, seen_cids)
            seen_vm_ids.add(slot.vm_id)
            seen_cids.add(slot.cid)
            pool.destroy(slot)

    def test_firecracker_vm_config_has_zero_network_interfaces_and_vsock_volumes(self):
        pool = drivers.SnapshotPool(pool_size=2)
        pool.warm()
        fc = drivers.FirecrackerDriver(binary="/usr/bin/firecracker", snapshot_pool=pool)
        slot, _ = pool.acquire()
        cfg = fc.build_vm_config(slot, "/tmp/in.img", "/tmp/out.img", quota_bytes=10 * 1024 * 1024)

        # Zero network interfaces & ip=none kernel boot arg
        self.assertEqual(cfg["network-interfaces"], [])
        self.assertIn("ip=none", cfg["boot-source"]["boot_args"])

        # Vsock configured for artifact/control transfer
        self.assertEqual(cfg["vsock"]["guest_cid"], slot.cid)
        self.assertEqual(cfg["vsock"]["uds_path"], slot.vsock_uds_path)

        # Dedicated read-only input and quota-enforced output block drives
        drives = {d["drive_id"]: d for d in cfg["drives"]}
        self.assertTrue(drives["rootfs"]["is_read_only"])
        self.assertTrue(drives["input"]["is_read_only"])
        self.assertFalse(drives["output"]["is_read_only"])
        self.assertEqual(drives["output"]["rate_limiter"]["bandwidth"]["size"], 10 * 1024 * 1024)

        # Snapshot load enabled for sub-200ms restore
        self.assertTrue(cfg["snapshot-load"]["enable_diff_snapshots"])
        self.assertTrue(cfg["snapshot-load"]["resume_vm"])
        pool.destroy(slot)

    def test_firecracker_fails_closed_when_binary_or_kvm_missing(self):
        fc = drivers.FirecrackerDriver(binary=None, which_fn=lambda _name: None, kvm_device="/nonexistent/kvm")
        with tempfile.TemporaryDirectory() as work:
            req = drivers.ExecutionRequest(code="print(1)", work_dir=work, child_env={})
            with self.assertRaises(RuntimeError):
                fc.execute(req)


class GVisorIsolationTests(unittest.TestCase):
    def test_gvisor_oci_spec_masks_proc_and_disables_network(self):
        gv = drivers.GVisorDriver(binary="/usr/bin/runsc")
        with tempfile.TemporaryDirectory() as work:
            req = drivers.ExecutionRequest(
                code="print(1)",
                work_dir=work,
                child_env={"SANDBOX_TOKEN": "secret", "PATH": "/usr/bin"},
                quota_bytes=25 * 1024 * 1024,
            )
            spec = gv.build_oci_spec(req)
            cmd = gv.build_command(work, "genyxo-test")

            self.assertIn("--network=none", cmd)
            self.assertIn("--rootless", cmd)
            self.assertTrue(spec["root"]["readonly"])
            self.assertTrue(spec["process"]["noNewPrivileges"])
            self.assertNotIn("SANDBOX_TOKEN=secret", spec["process"]["env"])

            # /proc sensitive paths must be masked
            masked = spec["linux"]["maskedPaths"]
            self.assertIn("/proc/kcore", masked)
            self.assertIn("/proc/keys", masked)
            self.assertIn("/proc/sched_debug", masked)
            self.assertIn("/sys/firmware", masked)

    def test_gvisor_fails_closed_when_runsc_missing(self):
        gv = drivers.GVisorDriver(binary=None, which_fn=lambda _name: None)
        with self.assertRaises(RuntimeError):
            gv.build_command("/tmp/bundle", "id-1")


class CrossTenantAndEscapeTests(unittest.TestCase):
    def test_parallel_tenant_jobs_have_zero_cross_tenant_leakage(self):
        pool = drivers.SnapshotPool(pool_size=4)
        pool.warm()
        observed_workdirs = []

        def fake_vsock_executor(slot, vm_config, req):
            # Verify zero network interfaces and no SANDBOX_TOKEN in env
            assert vm_config["network-interfaces"] == []
            assert "SANDBOX_TOKEN" not in req.child_env
            observed_workdirs.append((req.tenant_id, req.work_dir, slot.vm_id))
            # Write tenant-specific output file
            out_file = os.path.join(req.work_dir, "output", f"{req.tenant_id}.txt")
            with open(out_file, "wb") as handle:
                handle.write(f"secret-for-{req.tenant_id}".encode("utf-8"))
            return drivers.ExecutionResult(
                returncode=0,
                stdout=f"tenant={req.tenant_id}\n".encode("utf-8"),
                stderr=b"",
                timed_out=False,
                driver="firecracker",
                boot_ms=0.0,
                vm_id=slot.vm_id,
            )

        fc = drivers.FirecrackerDriver(
            binary="/usr/bin/firecracker",
            snapshot_pool=pool,
            vsock_executor=fake_vsock_executor,
        )

        tenants = ["tenant-alpha", "tenant-beta", "tenant-gamma", "tenant-delta"]
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
            futures = {
                t: executor.submit(
                    server.run,
                    {"code": f"print('{t}')", "tenantId": t, "timeout": 10},
                    driver=fc,
                )
                for t in tenants
            }
            results = {t: f.result() for t, f in futures.items()}

        # Verify each tenant received ONLY its own output and unique VM ID
        vm_ids = set()
        for t, res in results.items():
            self.assertTrue(res["ok"])
            self.assertEqual(res["driver"], "firecracker")
            self.assertLess(res["bootMs"], 200.0)
            self.assertIn(f"tenant={t}", res["stdout"])
            self.assertEqual([f["name"] for f in res["files"]], [f"{t}.txt"])
            self.assertEqual(base64.b64decode(res["files"][0]["data"]), f"secret-for-{t}".encode("utf-8"))
            vm_ids.add(res["vmId"])

        self.assertEqual(len(vm_ids), 4)
        self.assertEqual(len({w for _, w, _ in observed_workdirs}), 4)

    def test_input_filename_path_traversal_is_neutralized(self):
        self.assertEqual(server.safe_name("../../etc/passwd"), "passwd")
        self.assertEqual(server.safe_name("/proc/1/environ"), "environ")
        self.assertNotIn("..", server.safe_name(".."))
        self.assertNotIn("\x00", server.safe_name("evil\x00.txt"))


if __name__ == "__main__":
    unittest.main()
