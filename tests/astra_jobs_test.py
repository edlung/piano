"""Run the real prepare / authorize / start / results lifecycle without a network."""

import asyncio
from unittest.mock import patch

from audio_jobs_api_test import ApiTestCase, _bearer, _wav_bytes

from workers.api.db import db_get_job
from workers.astra import access, contract, pipeline, transport

CODE = "astra-studio-1-sparse-7-200"


class StudioJobTest(ApiTestCase):
    def file(self, headers, code=CODE):
        return self.client.post(
            "/api/audio-import/jobs",
            data={"backend": code, "runDemucs": "true"},
            files={"file": ("private-name.wav", _wav_bytes(), "audio/wav")},
            headers=headers,
        )

    def test_reject_missing_permission_before_dispatch(self):
        consent = {"X-Piano-Astra": "charts-notes-v1"}
        with patch.object(access, "credential", side_effect=lambda user: b"test" if user == "owner" else None):
            assert self.file(consent).status_code == 403
            assert self.file(_bearer("owner")).status_code == 403
            assert self.file({**_bearer("other"), **consent}).status_code == 403
            assert (
                self.client.post(
                    "/api/audio-import/jobs",
                    json={"sourceType": "youtube", "url": "https://youtu.be/abc123", "backend": CODE},
                    headers={**_bearer("owner"), **consent},
                ).status_code
                == 403
            )
        assert self.transcriber.calls == 0

    def test_owner_explicit_separation_setting(self):
        auth = _bearer("owner")
        with patch.object(access, "credential", return_value=b"test"):
            response = self.file({**auth, "X-Piano-Astra": "charts-notes-v1"}, CODE + "-parts")
            assert response.status_code == 200
            job = asyncio.run(db_get_job(response.json()["jobId"]))
            assert job["runDemucs"] and job["backend"] == CODE + "-parts"
        assert self.transcriber.calls == 0

    def test_owner_job_keeps_source_and_cloud_score_separate(self):
        auth = _bearer("owner")
        stages = []

        def mock_batch(_secret, _root, jobs, _cap, *, retain, allocation):
            assert not retain and allocation[1] == 2000000
            key, payload, decode = jobs[0]
            stages.append(key.split("/")[-2])
            assert "private-name" not in str(payload)
            reply = {"events": [[66, 200, 650, 0]]} if stages[-1] == "vision" else {"left": [[43, 100, 400, 49]]}
            return {key: dict(status="ok", reserved=1450, **decode(reply))}

        with (
            patch.object(access, "credential", side_effect=lambda user: b"test" if user == "owner" else None),
            patch.object(contract, "diagram", return_value=b"test-png"),
            patch.object(pipeline, "read_wave", return_value=b"0" * 16000),
            patch.object(transport, "batch", side_effect=mock_batch),
        ):
            prepared = self.file({**auth, "X-Piano-Astra": "charts-notes-v1"})
            assert prepared.status_code == 200
            job = prepared.json()["jobId"]
            path = "/api/audio-import/jobs/" + job
            assert "capability" not in prepared.json()
            assert self.client.post(path + "/start", headers=_bearer("other")).status_code == 404
            assert not stages
            assert self.client.post(path + "/start", headers=auth).status_code == 200
            self.wait_status(job, auth, {"completed"})
            assert self.client.get(path + "/result").status_code == 404
            result = self.client.get(path + "/result", headers=auth).json()["timelineTrack"]
        assert self.transcriber.backends == ["ensemble"]
        assert stages == ["vision", "arrange"]
        assert result["notes"][0]["pitch"] == 60
        meta = result["analysis"]["astra"]
        assert meta["events"] == [[66, 200, 650, "lead"]] and meta["left"] == [[43, 100, 400, 49]]
        assert meta["costMicro"] == 2900
        assert meta["style"] == "sparse" and meta["span"] == 7
        assert not asyncio.run(db_get_job(job))["runDemucs"]
