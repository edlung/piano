"""Owned subprocess boundary: every job-owned process stops and is reaped.

Real child process trees (isolated Python processes); nothing outside the
test's own trees is signalled.  Liveness distinguishes running/sleeping
processes from zombies (Linux state Z), which hold no CPU/RAM.
"""

import os
import signal
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

from workers.audio_analysis import managed_process as mp

LINUX = sys.platform.startswith("linux")


def proc_state(pid: int) -> str:
    try:
        raw = Path(f"/proc/{pid}/stat").read_text()
    except OSError:
        return "gone"
    return raw[raw.rfind(")") + 2 :].split()[0]


def is_live(pid: int) -> bool:
    return proc_state(pid) not in ("gone", "Z", "X")


def ignores_sigterm(pid: int) -> bool:
    """True once *pid* has installed SIG_IGN for SIGTERM (Linux SigIgn mask)."""
    try:
        status = Path(f"/proc/{pid}/status").read_text()
    except OSError:
        return False
    sig_ign = int(status.split("SigIgn:")[1].split()[0], 16)
    return bool(sig_ign & (1 << (signal.SIGTERM - 1)))


def wait_until(predicate, timeout=10.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.05)
    return predicate()


# A leader that starts a descendant ignoring SIGTERM, records both pids only
# once the descendant reports that SIG_IGN is installed (so stopping it needs
# SIGKILL), then sleeps for argv[2] seconds (or exits at once on SIGTERM itself).
STUBBORN_TREE = r"""
import os, signal, subprocess, sys, time
out = sys.argv[1]
child = subprocess.Popen([sys.executable, "-c",
    "import os, signal, time; signal.signal(signal.SIGTERM, signal.SIG_IGN); "
    "print('ready', flush=True); time.sleep(300)"], stdout=subprocess.PIPE)
child.stdout.readline()  # the descendant ignores SIGTERM from here on
open(out, "w").write(f"{os.getpid()} {child.pid}")
time.sleep(float(sys.argv[2]))
"""

POLITE_TREE = r"""
import os, subprocess, sys, time
out = sys.argv[1]
child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(300)"])
open(out, "w").write(f"{os.getpid()} {child.pid}")
time.sleep(300)
"""

# Leader ignores SIGTERM and keeps an un-reaped exited child (a zombie).
ZOMBIE_TREE = r"""
import os, signal, subprocess, sys, time
signal.signal(signal.SIGTERM, signal.SIG_IGN)
out = sys.argv[1]
child = subprocess.Popen([sys.executable, "-c", "pass"])
time.sleep(0.5)  # child exits; never waited for -> zombie
open(out, "w").write(f"{os.getpid()} {child.pid}")
time.sleep(300)
"""


@unittest.skipUnless(LINUX, "process-tree inspection uses /proc")
class ManagedProcessBoundaryTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.pids_file = Path(self.tmp.name) / "pids"
        self._grace = mp.TERMINATE_GRACE_SECONDS
        mp.TERMINATE_GRACE_SECONDS = 0.5
        self.spawned: list[int] = []

    def tearDown(self):
        mp.TERMINATE_GRACE_SECONDS = self._grace
        for pid in self.spawned:  # safety net: only our own test processes
            if is_live(pid):
                os.kill(pid, signal.SIGKILL)
        self.tmp.cleanup()

    def read_pids(self, timeout: float = 10.0) -> list[int]:
        self.assertTrue(wait_until(lambda: self.pids_file.exists() and self.pids_file.read_text().strip(), timeout))
        pids = [int(value) for value in self.pids_file.read_text().split()]
        self.spawned += pids
        return pids

    def read_stubborn_pids(self, timeout: float = 10.0) -> list[int]:
        """STUBBORN_TREE pids; its descendant must already ignore SIGTERM."""
        pids = self.read_pids(timeout)
        self.assertTrue(ignores_sigterm(pids[1]), f"descendant {pids[1]} does not ignore SIGTERM yet")
        return pids

    def run_in_thread(self, command, **kwargs):
        outcome: dict = {}

        def target():
            started = time.monotonic()
            try:
                outcome["result"] = mp.run_managed(command, **kwargs)
            except BaseException as exc:  # noqa: BLE001 - asserted by the test
                outcome["error"] = exc
            outcome["elapsed"] = time.monotonic() - started

        thread = threading.Thread(target=target)
        thread.start()
        return thread, outcome

    def assert_tree_stopped(self, pids):
        for pid in pids:
            self.assertFalse(is_live(pid), f"owned pid {pid} still {proc_state(pid)}")

    # -- cancellation / timeout / normal exit with a SIGTERM-ignoring child ----

    def test_cancel_stops_sigterm_ignoring_descendant_after_leader_exits(self):
        cancel = threading.Event()
        thread, outcome = self.run_in_thread(
            [sys.executable, "-c", STUBBORN_TREE, str(self.pids_file), "300"], cancel_check=cancel.is_set, timeout=60
        )
        pids = self.read_stubborn_pids()
        cancel.set()
        thread.join(30)
        self.assertFalse(thread.is_alive())
        self.assertIsInstance(outcome.get("error"), mp.JobCancelled)
        self.assert_tree_stopped(pids)

    def test_timeout_stops_sigterm_ignoring_descendant(self):
        # The timeout must outlast tree startup under load, or the leader is
        # killed before it records the pids this test checks.
        thread, outcome = self.run_in_thread(
            [sys.executable, "-c", STUBBORN_TREE, str(self.pids_file), "300"], cancel_check=lambda: False, timeout=8.0
        )
        pids = self.read_stubborn_pids()
        thread.join(30)
        self.assertIsInstance(outcome.get("error"), subprocess.TimeoutExpired)
        self.assert_tree_stopped(pids)

    def test_normal_leader_exit_still_cleans_the_owned_group(self):
        thread, outcome = self.run_in_thread(
            [sys.executable, "-c", STUBBORN_TREE, str(self.pids_file), "0.3"], timeout=60
        )
        pids = self.read_stubborn_pids()
        thread.join(30)
        self.assertIn("result", outcome, outcome.get("error"))
        self.assertEqual(outcome["result"].returncode, 0)
        self.assert_tree_stopped(pids)

    def test_polite_children_stop_promptly(self):
        cancel = threading.Event()
        thread, outcome = self.run_in_thread(
            [sys.executable, "-c", POLITE_TREE, str(self.pids_file)], cancel_check=cancel.is_set, timeout=60
        )
        pids = self.read_pids()
        cancel.set()
        thread.join(30)
        self.assertIsInstance(outcome.get("error"), mp.JobCancelled)
        self.assertLess(outcome["elapsed"], 10)
        self.assert_tree_stopped(pids)

    def test_zombies_do_not_block_cleanup(self):
        """An exited, un-reaped member is not running work; cleanup must end."""
        cancel = threading.Event()
        thread, outcome = self.run_in_thread(
            [sys.executable, "-c", ZOMBIE_TREE, str(self.pids_file)], cancel_check=cancel.is_set, timeout=60
        )
        leader, zombie = self.read_pids()
        self.assertTrue(wait_until(lambda: proc_state(zombie) == "Z", 5), proc_state(zombie))
        cancel.set()
        thread.join(30)
        self.assertFalse(thread.is_alive(), "cleanup waited forever on a zombie")
        self.assertIsInstance(outcome.get("error"), mp.JobCancelled)
        self.assertFalse(is_live(leader))  # SIGTERM-ignoring leader was killed
        self.assertEqual(proc_state(zombie), "gone", "the orphaned zombie was reaped by the supervisor")

    def test_owned_leader_is_reaped_and_unrelated_process_untouched(self):
        unrelated = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"], start_new_session=True)
        self.spawned.append(unrelated.pid)
        observed = {}
        original_popen = mp.subprocess.Popen

        def recording_popen(*args, **kwargs):
            process = original_popen(*args, **kwargs)
            observed["supervisor"] = process.pid
            return process

        mp.subprocess.Popen = recording_popen
        try:
            cancel = threading.Event()
            thread, outcome = self.run_in_thread(
                [sys.executable, "-c", STUBBORN_TREE, str(self.pids_file), "300"], cancel_check=cancel.is_set
            )
            pids = self.read_stubborn_pids()
            cancel.set()
            thread.join(30)
        finally:
            mp.subprocess.Popen = original_popen
        self.assertIsInstance(outcome.get("error"), mp.JobCancelled)
        self.assert_tree_stopped(pids)
        self.assertEqual(proc_state(observed["supervisor"]), "gone", "supervisor reaped, not left as zombie")
        self.assertTrue(is_live(unrelated.pid), "a process outside the owned group is never signalled")
        unrelated.kill()
        unrelated.wait()

    # -- hard death of the hosting worker ----------------------------------

    def test_parent_sigkill_stops_the_whole_owned_tree(self):
        """M2: SIGKILL of the API/Celery process must not leave owned work running."""
        host = Path(self.tmp.name) / "host.py"
        host.write_text(
            "import sys\n"
            f"sys.path.insert(0, {str(Path(__file__).resolve().parent.parent)!r})\n"
            "from workers.audio_analysis import managed_process as mp\n"
            "mp.TERMINATE_GRACE_SECONDS = 0.5\n"
            f"mp.run_managed([sys.executable, '-c', {STUBBORN_TREE!r}, {str(self.pids_file)!r}, '300'])\n"
        )
        worker = subprocess.Popen([sys.executable, str(host)])
        self.spawned.append(worker.pid)
        # The host imports the workers.audio_analysis package, whose __init__
        # pulls in librosa (8-11 s here), so only startup gets a longer wait.
        leader, descendant = self.read_stubborn_pids(timeout=60)
        self.assertTrue(is_live(leader) and is_live(descendant))
        worker.kill()  # hard death: no Python cleanup runs in the worker
        worker.wait()
        self.assertTrue(
            wait_until(lambda: not is_live(leader) and not is_live(descendant), 15),
            f"leader={proc_state(leader)} descendant={proc_state(descendant)}",
        )

    def test_missing_executable_raises_file_not_found(self):
        with self.assertRaises(FileNotFoundError):
            mp.run_managed(["/nonexistent/definitely-not-a-binary"], timeout=10)


if __name__ == "__main__":
    unittest.main()
