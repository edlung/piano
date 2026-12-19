"""Admission preview and isolated, versioned repertoire drafts."""

import json
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from pydantic import ValidationError

from workers.api import host_capacity as host
from workers.api.routes_audio_import import ImportPreview, estimate_import
from workers.api.routes_queue import Delivery, Draft, Piece, reconcile
from workers.api.snapshot_budget import MIB, estimate, required_bytes


def test_import_preview_estimates_real_clip_and_active_writers(tmp_path):
    pytest.importorskip("fcntl")
    db = tmp_path / "piano.db"
    db.touch()
    minimum = required_bytes(db)
    space = SimpleNamespace(free=minimum + 297 * MIB)
    with (
        patch.object(host, "protected_database", return_value=db),
        patch.object(host, "shared_directory", return_value=tmp_path / "locks"),
        patch.object(host.shutil, "disk_usage", return_value=space),
        patch("workers.api.routes_audio_import.STORAGE_DIR", tmp_path),
    ):
        small = ImportPreview(sourceType="file", size=5 * MIB, seconds=30, runDemucs=False)
        assert estimate_import(small)["ready"]
        large = estimate_import(small.model_copy(update={"seconds": 600}))
        assert not large["ready"] and large["missingMiB"] == 11
        assert 30 <= large["shorterSeconds"] < 600
        assert estimate_import(small.model_copy(update={"seconds": large["shorterSeconds"]}))["ready"]
        assert not estimate_import(small.model_copy(update={"seconds": large["shorterSeconds"] + 1}))["ready"]
        huge = estimate_import(small.model_copy(update={"size": 80 * MIB}))
        assert not huge["ready"] and huge["shorterSeconds"] is None
        assert not estimate_import(small.model_copy(update={"runDemucs": True, "seconds": 60}))["ready"]
        assert not estimate_import(small.model_copy(update={"sourceType": "youtube", "size": 0}))["ready"]
        clip = {"clipEnd": 30}
        space.free = minimum + estimate(5 * MIB, clip)
        assert host.forecast(tmp_path, 5 * MIB, clip)["ready"]
        with host.admission(tmp_path, 5 * MIB, clip) as admitted:
            assert admitted
            assert not host.forecast(tmp_path, 5 * MIB, clip)["ready"]
        space.free -= 1
        assert not host.forecast(tmp_path, 5 * MIB, clip)["ready"]
        with host.admission(tmp_path, 5 * MIB, clip) as admitted:
            assert not admitted
        assert not list((tmp_path / "locks").iterdir())
    with pytest.raises(ValidationError):
        ImportPreview.model_validate({**small.model_dump(), "file": "unnecessary.wav"})


def test_drafts_require_a_choice_when_two_devices_disagree():
    a = Piece(
        ref="legacy-0123456789abcdef", score="4-a", tempo=100, hand="both", first=0, last=3, seconds=300, full=False
    )
    b = a.model_copy(update={"ref": "legacy-abcdef0123456789"})
    draft = Draft(minutes=10, pinned=True, line=[a, b])
    local = Delivery(write=True, draft=draft)
    remote = Delivery(write=True, draft=Draft(minutes=10, pinned=True, line=[b, a]))
    result = reconcile("{}", local)
    raw = result.model_dump_json(exclude={"conflict"})
    assert reconcile(raw, local) == result
    conflict = reconcile(raw, remote)
    assert conflict.conflict and conflict.revision == 1 and conflict.draft == draft
    accepted = reconcile(raw, remote.model_copy(update={"revision": 1}))
    assert accepted.revision == 2 and accepted.draft == remote.draft
    assert "cursor" not in json.loads(raw)
    assert reconcile(raw, Delivery(write=True, revision=1)).draft is None
    for line in [[a, a], [], [a, b, a, b], [a.model_copy(update={"seconds": 630})]]:
        with pytest.raises(ValidationError):
            Draft(minutes=10, pinned=False, line=line)
    with pytest.raises(ValidationError):
        Delivery.model_validate({"cursor": {}})
