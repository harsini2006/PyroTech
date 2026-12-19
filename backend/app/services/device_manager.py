from __future__ import annotations

import asyncio
from datetime import datetime, timezone

from app.config import Settings
from app.core.events import EventHub
from app.hardware.arduino_adapter import ArduinoAdapter
from app.hardware.mock_adapter import MockAdapter
from app.hardware.raspberry_pi_adapter import RaspberryPiAdapter
from app.models.robot import ConnectionState, HeartbeatIn, RobotStatus


class DeviceManager:
    def __init__(self, settings: Settings, events: EventHub) -> None:
        self.settings = settings
        self.events = events
        self._heartbeat_at: datetime | None = None
        self._device_id: str | None = None
        self._components: dict[str, str] = {}
        self._last_published_state: ConnectionState | None = None
        self.adapter = MockAdapter() if settings.mode == "simulation" else None
        self._arduino = ArduinoAdapter()
        self._raspberry_pi = RaspberryPiAdapter()

    async def record_heartbeat(self, heartbeat: HeartbeatIn) -> RobotStatus:
        self._heartbeat_at = datetime.now(timezone.utc)
        self._device_id = heartbeat.device_id
        self._components = dict(heartbeat.components)
        status = self.status()
        await self.events.publish("robot.heartbeat", status.model_dump(mode="json", by_alias=True))
        return status

    def status(self) -> RobotStatus:
        if self.settings.mode == "simulation":
            adapter = self.adapter.status() if self.adapter else {}
            return RobotStatus(
                mode="simulation",
                adapter=str(adapter.get("adapter", "mock")),
                connection_state=ConnectionState.NOT_APPLICABLE,
                hardware_connected=None,
                heartbeat_at=None,
                reported_components={},
                physical_commands_enabled=False,
                note="Mock adapter ready; this does not indicate physical hardware connectivity.",
            )

        if self._heartbeat_at is None:
            state = ConnectionState.UNKNOWN
            age = None
        else:
            age = max(0.0, (datetime.now(timezone.utc) - self._heartbeat_at).total_seconds())
            state = (
                ConnectionState.CONNECTED
                if age <= self.settings.heartbeat_timeout_seconds
                else ConnectionState.STALE
            )
        return RobotStatus(
            mode="hardware",
            adapter="arduino+raspberry_pi (transport adapters not implemented)",
            connection_state=state,
            hardware_connected=True if state == ConnectionState.CONNECTED else False if state == ConnectionState.STALE else None,
            heartbeat_at=self._heartbeat_at,
            heartbeat_age_seconds=age,
            reported_components=self._components,
            physical_commands_enabled=False,
            note=(
                "Connected means a token-authenticated device heartbeat was received; "
                "it does not verify each component or enable actuator control."
                if state == ConnectionState.CONNECTED
                else "No recent device heartbeat is available; physical connectivity is unknown."
            ),
        )

    async def monitor(self, stop_event: asyncio.Event, interval_seconds: float) -> None:
        previous: ConnectionState | None = None
        while not stop_event.is_set():
            current = self.status()
            if current.connection_state != previous:
                previous = current.connection_state
                await self.events.publish("robot.connection", current.model_dump(mode="json", by_alias=True))
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=interval_seconds)
            except TimeoutError:
                continue

    def adapter_diagnostics(self) -> list[dict[str, object]]:
        if self.settings.mode == "simulation":
            return [self.adapter.status() if self.adapter else MockAdapter().status()]
        return [self._arduino.status(), self._raspberry_pi.status()]
