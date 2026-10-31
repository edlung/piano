"""Memory-aware admission control (D6): learned cost lowers JOB_MAX_PROCESSING."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path

from workers.audio_analysis import resource_budget


class IsolatedStatsTest(unittest.TestCase):
    """Point the module at a throwaway stats file, like db.py's SQLITE_PATH."""

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(prefix="piano_resource_budget_")
        self._saved_path = resource_budget.STATS_PATH
        resource_budget.STATS_PATH = Path(self._tmp.name) / "resource_budget.json"
        self._saved_env = os.environ.get("AUDIO_JOBS_MEMORY_BUDGET_BYTES")
        os.environ.pop("AUDIO_JOBS_MEMORY_BUDGET_BYTES", None)

    def tearDown(self) -> None:
        resource_budget.STATS_PATH = self._saved_path
        if self._saved_env is None:
            os.environ.pop("AUDIO_JOBS_MEMORY_BUDGET_BYTES", None)
        else:
            os.environ["AUDIO_JOBS_MEMORY_BUDGET_BYTES"] = self._saved_env
        self._tmp.cleanup()


class RecordAndRecallTest(IsolatedStatsTest):
    def test_nothing_measured_yet_returns_none(self) -> None:
        self.assertIsNone(resource_budget.learned_peak_rss_bytes())

    def test_recorded_cost_is_recalled(self) -> None:
        resource_budget.record_job_cost("librosa", 300 * 1024 * 1024)
        self.assertEqual(resource_budget.learned_peak_rss_bytes(), 300 * 1024 * 1024)

    def test_worst_backend_wins_across_all_backends(self) -> None:
        resource_budget.record_job_cost("librosa", 100 * 1024 * 1024)
        resource_budget.record_job_cost("basic_pitch", 500 * 1024 * 1024)
        resource_budget.record_job_cost("librosa", 50 * 1024 * 1024)
        self.assertEqual(resource_budget.learned_peak_rss_bytes(), 500 * 1024 * 1024)

    def test_zero_or_missing_samples_are_never_recorded(self) -> None:
        resource_budget.record_job_cost("librosa", 0)
        resource_budget.record_job_cost("librosa", None)
        resource_budget.record_job_cost(None, 100 * 1024 * 1024)
        resource_budget.record_job_cost("librosa", -5)
        self.assertIsNone(resource_budget.learned_peak_rss_bytes())

    def test_history_is_bounded_so_an_old_outlier_eventually_falls_off(self) -> None:
        resource_budget.record_job_cost("librosa", 900 * 1024 * 1024)  # one huge early run
        for _ in range(resource_budget._HISTORY_LIMIT):
            resource_budget.record_job_cost("librosa", 10 * 1024 * 1024)
        self.assertEqual(resource_budget.learned_peak_rss_bytes(), 10 * 1024 * 1024)

    def test_survives_across_processes_via_the_file(self) -> None:
        resource_budget.record_job_cost("demucs", 400 * 1024 * 1024)
        on_disk = json.loads(resource_budget.STATS_PATH.read_text(encoding="utf-8"))
        self.assertEqual(on_disk, {"demucs": [400 * 1024 * 1024]})

    def test_a_corrupt_stats_file_is_treated_as_empty_not_an_error(self) -> None:
        resource_budget.STATS_PATH.parent.mkdir(parents=True, exist_ok=True)
        resource_budget.STATS_PATH.write_text("not json", encoding="utf-8")
        self.assertIsNone(resource_budget.learned_peak_rss_bytes())
        # And a later write still succeeds, overwriting the garbage.
        resource_budget.record_job_cost("librosa", 1024 * 1024)
        self.assertEqual(resource_budget.learned_peak_rss_bytes(), 1024 * 1024)


class MemoryBudgetTest(IsolatedStatsTest):
    def test_explicit_env_var_wins(self) -> None:
        os.environ["AUDIO_JOBS_MEMORY_BUDGET_BYTES"] = "123456789"
        self.assertEqual(resource_budget.memory_budget_bytes(), 123456789)

    def test_non_integer_env_var_is_ignored_not_fatal(self) -> None:
        os.environ["AUDIO_JOBS_MEMORY_BUDGET_BYTES"] = "not-a-number"
        # Falls through to the /proc/meminfo-derived figure (or None on a
        # platform without it) instead of raising.
        resource_budget.memory_budget_bytes()

    def test_falls_back_to_a_fraction_of_total_memory(self) -> None:
        original = resource_budget._read_meminfo_total_bytes
        resource_budget._read_meminfo_total_bytes = lambda: 1000
        try:
            self.assertEqual(resource_budget.memory_budget_bytes(), 600)
        finally:
            resource_budget._read_meminfo_total_bytes = original

    def test_no_memory_figure_available_is_none_not_a_guess(self) -> None:
        original = resource_budget._read_meminfo_total_bytes
        resource_budget._read_meminfo_total_bytes = lambda: None
        try:
            self.assertIsNone(resource_budget.memory_budget_bytes())
        finally:
            resource_budget._read_meminfo_total_bytes = original


class EffectiveMaxProcessingTest(IsolatedStatsTest):
    def test_unmeasured_system_keeps_the_configured_cap(self) -> None:
        # No job has ever been measured: nothing to derive a stricter cap
        # from, so the operator's own number stands unchanged.
        self.assertEqual(resource_budget.effective_max_processing(8), 8)

    def test_a_cap_of_one_is_never_touched(self) -> None:
        resource_budget.record_job_cost("librosa", 999 * 1024 * 1024 * 1024)
        self.assertEqual(resource_budget.effective_max_processing(1), 1)

    def test_derived_cap_lowers_when_memory_is_tight(self) -> None:
        os.environ["AUDIO_JOBS_MEMORY_BUDGET_BYTES"] = str(500 * 1024 * 1024)
        resource_budget.record_job_cost("basic_pitch", 200 * 1024 * 1024)
        # floor(500 / 200) = 2, below the configured ceiling of 8.
        self.assertEqual(resource_budget.effective_max_processing(8), 2)

    def test_derived_cap_never_exceeds_the_configured_ceiling(self) -> None:
        os.environ["AUDIO_JOBS_MEMORY_BUDGET_BYTES"] = str(10 * 1024 * 1024 * 1024)
        resource_budget.record_job_cost("librosa", 1024)  # tiny: budget / cost is huge
        self.assertEqual(resource_budget.effective_max_processing(8), 8)

    def test_derived_cap_is_never_below_one(self) -> None:
        os.environ["AUDIO_JOBS_MEMORY_BUDGET_BYTES"] = str(1024)
        resource_budget.record_job_cost("demucs", 10 * 1024 * 1024 * 1024)  # far over budget
        self.assertEqual(resource_budget.effective_max_processing(8), 1)


if __name__ == "__main__":
    unittest.main()
