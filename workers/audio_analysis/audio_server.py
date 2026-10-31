#!/usr/bin/env python3
"""Local web server for the Piano audio-analysis workflow.

DEPRECATED: Use ``python -m workers.api.main`` (FastAPI) instead.
This file is kept as a lightweight fallback when FastAPI is unavailable.
"""

from __future__ import annotations

import argparse
import json
from email.parser import BytesParser
from email.policy import default
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

DEFAULT_UPLOAD_DIR = Path("storage/uploads")
DEFAULT_OUTPUT_DIR = Path("storage/generated")


class AudioAnalysisHandler(SimpleHTTPRequestHandler):
    upload_dir = DEFAULT_UPLOAD_DIR
    output_dir = DEFAULT_OUTPUT_DIR
    projects_dir = Path("storage/projects")

    # ------------------------------------------------------------------
    # Route dispatch
    # ------------------------------------------------------------------

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        if path == "/api/audio-jobs":
            return self._wrap(self.handle_audio_job_upload)
        if path == "/api/projects":
            return self._wrap(self.handle_project_save)
        return super().do_POST()

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/api/projects":
            return self._wrap(self.handle_project_list)
        if path.startswith("/api/projects/"):
            project_id = path[len("/api/projects/") :].strip("/")
            if project_id:
                return self._wrap(lambda: self.handle_project_load(project_id))
        return super().do_GET()

    def do_DELETE(self) -> None:
        path = urlparse(self.path).path
        if path.startswith("/api/projects/"):
            project_id = path[len("/api/projects/") :].strip("/")
            if project_id:
                return self._wrap(lambda: self.handle_project_delete(project_id))
        self.send_error(HTTPStatus.NOT_FOUND, "Unknown endpoint")

    def do_OPTIONS(self) -> None:
        """Handle CORS preflight for all API routes."""
        path = urlparse(self.path).path
        if path.startswith("/api/"):
            self.send_response(HTTPStatus.NO_CONTENT)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()
            return
        super().do_OPTIONS()

    # ------------------------------------------------------------------
    # Error boundary
    # ------------------------------------------------------------------

    def _wrap(self, handler) -> None:
        try:
            payload = handler()
            self.write_json(HTTPStatus.OK, payload)
        except PermissionError as error:
            self.write_json(HTTPStatus.FORBIDDEN, {"ok": False, "error": str(error)})
        except ValueError as error:
            self.write_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": str(error)})
        except Exception as error:  # pragma: no cover - defensive HTTP boundary.
            self.write_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": str(error)})

    def handle_audio_job_upload(self) -> dict[str, Any]:
        raise PermissionError(
            "Legacy audio_server endpoints are disabled. Use the FastAPI backend (python -m workers.api.main)."
        )

    # ------------------------------------------------------------------
    # Project CRUD
    # ------------------------------------------------------------------

    def handle_project_list(self) -> list[dict[str, Any]]:
        raise PermissionError(
            "Legacy audio_server project endpoints are disabled. Use the FastAPI backend (python -m workers.api.main)."
        )

    def handle_project_save(self) -> dict[str, Any]:
        raise PermissionError(
            "Legacy audio_server project endpoints are disabled. Use the FastAPI backend (python -m workers.api.main)."
        )

    def handle_project_load(self, project_id: str) -> dict[str, Any]:
        raise PermissionError(
            "Legacy audio_server project endpoints are disabled. Use the FastAPI backend (python -m workers.api.main)."
        )

    def handle_project_delete(self, project_id: str) -> dict[str, Any]:
        raise PermissionError(
            "Legacy audio_server project endpoints are disabled. Use the FastAPI backend (python -m workers.api.main)."
        )

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def write_json(self, status: HTTPStatus, payload: dict[str, Any] | list[Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)


def parse_multipart_request(content_type: str, body: bytes) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    if not content_type.startswith("multipart/form-data"):
        raise ValueError("Expected multipart/form-data request")
    message = BytesParser(policy=default).parsebytes(
        f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode() + body
    )
    fields: dict[str, Any] = {}
    files: dict[str, dict[str, Any]] = {}
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if not name:
            continue
        filename = part.get_filename()
        content = part.get_payload(decode=True) or b""
        if filename:
            files[name] = {
                "filename": filename,
                "content": content,
                "contentType": part.get_content_type(),
            }
        else:
            fields[name] = content.decode(part.get_content_charset() or "utf-8")
    return fields, files


def truthy(value: Any) -> bool:
    return str(value).lower() in {"1", "true", "yes", "on"}


def safe_upload_name(filename: str) -> str:
    name = Path(filename).name
    cleaned = "".join(character if character.isalnum() or character in "._-" else "-" for character in name)
    return cleaned.strip(".-") or "audio.mp3"


def unique_path(path: Path) -> Path:
    if not path.exists():
        return path
    for index in range(1, 10_000):
        candidate = path.with_name(f"{path.stem}-{index}{path.suffix}")
        if not candidate.exists():
            return candidate
    raise RuntimeError(f"Could not create unique path for {path}")


def run_server(host: str, port: int, directory: Path, upload_dir: Path, output_dir: Path) -> None:
    handler = type(
        "ConfiguredAudioAnalysisHandler",
        (AudioAnalysisHandler,),
        {
            "upload_dir": upload_dir,
            "output_dir": output_dir,
        },
    )
    server = ThreadingHTTPServer((host, port), partial(handler, directory=str(directory)))
    print(f"Serving Piano app with audio API at http://{host}:{port}/apps/web/")
    print(f"POST audio files to http://{host}:{port}/api/audio-jobs")
    server.serve_forever()


def main() -> int:
    parser = argparse.ArgumentParser(description="Serve the web app with local audio-analysis API.")
    parser.add_argument("--host", default="localhost")
    parser.add_argument("--port", type=int, default=4173)
    parser.add_argument("--directory", type=Path, default=Path.cwd())
    parser.add_argument("--upload-dir", type=Path, default=DEFAULT_UPLOAD_DIR)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    args = parser.parse_args()
    run_server(args.host, args.port, args.directory, args.upload_dir, args.output_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
