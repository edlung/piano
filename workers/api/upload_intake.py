"""Bounded request-body intake for audio import preparation.

The body is read through :func:`bounded_receive`, which counts the bytes and
the time really spent receiving them (Content-Length is not trusted).  A
multipart upload is parsed as it arrives and its single file part is written
straight into a server-owned staging file — no whole-body buffer and no
spooled copy elsewhere — so the staged bytes never exceed the received bytes
the caller charged before intake began.  Writing stops at the intake
deadline, before the owning reservation can expire.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from pathlib import Path
from typing import IO

from python_multipart.exceptions import FormParserError
from python_multipart.multipart import MultipartParser, parse_options_header
from starlette.types import Message, Receive

from workers.audio_analysis.audio_import import AudioImportError

MAX_FIELDS = 8
MAX_FIELD_BYTES = 1024
FILE_FIELD = "file"


class IntakeLimitExceeded(OSError):
    """Request body exceeded its byte or time budget, or the client left."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def too_large(max_bytes: int) -> IntakeLimitExceeded:
    return IntakeLimitExceeded(413, f"File too large. Maximum size is {max_bytes // (1024 * 1024)} MB.")


def too_slow() -> IntakeLimitExceeded:
    return IntakeLimitExceeded(408, "The upload took too long. Please try again.")


def bounded_receive(receive: Receive, max_bytes: int, deadline: float, *, size_limit: int) -> Receive:
    """Wrap an ASGI ``receive``: at most *max_bytes* received before *deadline*.

    *deadline* is a ``time.monotonic()`` value; *size_limit* is the
    configured file limit reported in the 413 message.
    """
    received = 0

    async def limited() -> Message:
        nonlocal received
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise too_slow()
        try:
            message = await asyncio.wait_for(receive(), timeout=remaining)
        except TimeoutError as exc:
            raise too_slow() from exc
        if message.get("type") == "http.request":
            received += len(message.get("body", b""))
            if received > max_bytes:
                raise too_large(size_limit)
        elif message.get("type") == "http.disconnect":
            raise IntakeLimitExceeded(400, "The upload was interrupted.")
        return message

    return limited


class _Parts:
    """Collects multipart callbacks; file data is queued for the async writer."""

    def __init__(self) -> None:
        self.fields: dict[str, str] = {}
        self.file_name: str | None = None
        self.pending: list[bytes] = []
        self._headers: list[tuple[bytes, bytes]] = []
        self._header_name = b""
        self._header_value = b""
        self._name = ""
        self._is_file = False
        self._value = bytearray()

    def on_part_begin(self) -> None:
        self._headers, self._name, self._is_file, self._value = [], "", False, bytearray()

    def on_header_field(self, data: bytes, start: int, end: int) -> None:
        self._header_name += data[start:end]

    def on_header_value(self, data: bytes, start: int, end: int) -> None:
        self._header_value += data[start:end]

    def on_header_end(self) -> None:
        self._headers.append((self._header_name.lower(), self._header_value))
        self._header_name = self._header_value = b""

    def on_headers_finished(self) -> None:
        disposition = next((value for name, value in self._headers if name == b"content-disposition"), b"")
        _, options = parse_options_header(disposition)
        self._name = options.get(b"name", b"").decode("utf-8", "replace")
        if b"filename" in options:
            if self._name != FILE_FIELD or self.file_name is not None:
                raise AudioImportError("Upload exactly one audio file.")
            self._is_file = True
            self.file_name = options[b"filename"].decode("utf-8", "replace")
        elif len(self.fields) >= MAX_FIELDS:
            raise AudioImportError("Too many form fields.")

    def on_part_data(self, data: bytes, start: int, end: int) -> None:
        if self._is_file:
            self.pending.append(data[start:end])
            return
        self._value += data[start:end]
        if len(self._value) > MAX_FIELD_BYTES:
            raise AudioImportError("Form field too large.")

    def on_part_end(self) -> None:
        if not self._is_file:
            self.fields[self._name] = self._value.decode("utf-8", "replace")


async def stage_multipart(
    receive: Receive,
    content_type: str,
    target: Path,
    *,
    deadline: float,
    validate_filename: Callable[[str], str],
) -> tuple[dict[str, str], str, int]:
    """Stream a multipart upload's file part into *target* (created new).

    Returns ``(fields, validated file name, staged bytes)``.  The file name
    is validated before the first byte is written; nothing is written after
    *deadline*.
    """
    mime, options = parse_options_header(content_type)
    boundary = options.get(b"boundary")
    if mime != b"multipart/form-data" or not boundary:
        raise AudioImportError("Upload an audio file with sourceType=file.")
    parts = _Parts()
    callbacks = {
        name: getattr(parts, name)
        for name in (
            "on_part_begin",
            "on_part_data",
            "on_part_end",
            "on_header_field",
            "on_header_value",
            "on_header_end",
            "on_headers_finished",
        )
    }
    parser = MultipartParser(boundary, callbacks)  # type: ignore[arg-type]
    handle: IO[bytes] | None = None
    file_name = ""
    written = 0
    try:
        more_body = True
        while more_body:
            message = await receive()
            more_body = bool(message.get("more_body", False))
            parser.write(message.get("body", b""))
            if parts.file_name is not None and handle is None:
                file_name = validate_filename(parts.file_name or "audio")
                handle = await asyncio.to_thread(open, target, "xb")
            if parts.pending:
                if time.monotonic() >= deadline:
                    raise too_slow()
                chunk = b"".join(parts.pending)
                parts.pending.clear()
                assert handle is not None
                await asyncio.to_thread(handle.write, chunk)
                written += len(chunk)
        parser.finalize()
    except FormParserError as exc:
        raise AudioImportError("Malformed upload.") from exc
    finally:
        if handle is not None:
            await asyncio.to_thread(handle.close)
    if handle is None:
        raise AudioImportError("Upload an audio file with sourceType=file.")
    return parts.fields, file_name, written
