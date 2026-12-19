from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from uuid import uuid4

from app.core.events import EventHub
from app.core.storage import SQLiteStore
from app.models.incidents import IncidentRecord
from app.models.mission import MissionRecord
from app.models.telemetry import TelemetryRecord


class StateManager:
    """Owns the current process view and persists only received records."""

    def __init__(self, store: SQLiteStore, events: EventHub) -> None:
        self.store = store
        self.events = events
        self._lock = asyncio.Lock()
        self._latest_telemetry = store.latest_telemetry()

    async def latest_telemetry(self) -> TelemetryRecord | None:
        async with self._lock:
            return self._latest_telemetry

    async def record_telemetry(self, record: TelemetryRecord) -> None:
        async with self._lock:
            self.store.save_telemetry(record)
            self._latest_telemetry = record
        await self.events.publish("telemetry.sample", record.model_dump(mode="json", by_alias=True))

    async def clear_simulated_telemetry(self) -> None:
        async with self._lock:
            deleted = self.store.delete_simulated_telemetry()
            if self._latest_telemetry is not None and str(self._latest_telemetry.data_origin) == "SIMULATED":
                self._latest_telemetry = self.store.latest_telemetry(exclude_data_origin="SIMULATED")
            latest = self._latest_telemetry
        await self.events.publish(
            "telemetry.reset",
            {"deleted_simulated_samples": deleted, "remaining_sample": latest is not None},
        )

    async def create_incident(self, record: IncidentRecord) -> None:
        async with self._lock:
            self.store.save_incident(record)
        await self.events.publish("incident.recorded", record.model_dump(mode="json", by_alias=True))

    async def list_incidents(self, limit: int = 200) -> list[IncidentRecord]:
        async with self._lock:
            return self.store.list_incidents(limit)

    async def create_mission(self, record: MissionRecord) -> None:
        async with self._lock:
            self.store.save_mission(record)
        await self.events.publish("mission.drafted", record.model_dump(mode="json", by_alias=True))

    async def list_missions(self, limit: int = 200) -> list[MissionRecord]:
        async with self._lock:
            return self.store.list_missions(limit)

    async def get_mission(self, mission_id: str) -> MissionRecord | None:
        async with self._lock:
            return self.store.get_mission(mission_id)

    @staticmethod
    def new_record_id() -> str:
        return str(uuid4())

    @staticmethod
    def now() -> datetime:
        return datetime.now(timezone.utc)
