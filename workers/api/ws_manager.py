"""Simple WebSocket manager for real-time job progress updates."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket


@dataclass
class ConnectionState:
    websocket: WebSocket
    subscribed_jobs: set[str] = field(default_factory=set)


class JobProgressWS:
    """Manages WebSocket connections for audio import job progress."""

    def __init__(self) -> None:
        self._connections: dict[str, ConnectionState] = {}

    async def connect(self, websocket: WebSocket) -> str:
        """Accept a new WebSocket connection. Returns the connection ID."""
        await websocket.accept()
        conn_id = str(id(websocket))
        self._connections[conn_id] = ConnectionState(websocket=websocket)
        return conn_id

    def disconnect(self, conn_id: str) -> None:
        """Remove a disconnected client."""
        self._connections.pop(conn_id, None)

    def subscribe(self, conn_id: str, job_id: str) -> None:
        """Subscribe a connection to updates for a specific job."""
        state = self._connections.get(conn_id)
        if state:
            state.subscribed_jobs.add(job_id)

    def unsubscribe(self, conn_id: str, job_id: str) -> None:
        """Unsubscribe from a specific job."""
        state = self._connections.get(conn_id)
        if state:
            state.subscribed_jobs.discard(job_id)

    async def broadcast(self, job_id: str, event: dict[str, Any]) -> None:
        """Send a job status update to all clients subscribed to this job."""
        gone: list[str] = []
        for conn_id, state in self._connections.items():
            if job_id not in state.subscribed_jobs:
                continue
            try:
                await state.websocket.send_json(event)
            except Exception:
                gone.append(conn_id)
        for conn_id in gone:
            self.disconnect(conn_id)


# Singleton
ws_manager = JobProgressWS()
