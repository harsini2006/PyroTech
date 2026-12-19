from __future__ import annotations

from datetime import datetime, timezone

from app.config import Settings
from app.core.state_manager import StateManager
from app.models.telemetry import SensorHealthResponse, TelemetryLatestResponse, TelemetryRecord


class SensorService:
    def __init__(self, settings: Settings, state: StateManager) -> None:
        self.settings = settings
        self.state = state

    async def latest(self) -> TelemetryLatestResponse:
        record = await self.state.latest_telemetry()
        if record is None:
            return TelemetryLatestResponse(
                available=False,
                telemetry=None,
                message="No sensor sample has been received. No reading is being synthesized.",
            )
        age = max(0.0, (datetime.now(timezone.utc) - record.received_at).total_seconds())
        stale = age > self.settings.telemetry_stale_after_seconds
        record = record.model_copy(update={"is_stale": stale})
        no_channels = not record.sensors.has_readings()
        return TelemetryLatestResponse(
            available=True,
            telemetry=record,
            message=(
                "Sample is stale; it is retained as the last received sample."
                if stale
                else "No sensor channels reported in this sample."
                if no_channels
                else "Received sample; values are not interpreted as a fire decision."
            ),
        )

    async def health(self) -> SensorHealthResponse:
        record: TelemetryRecord | None = await self.state.latest_telemetry()
        if record is None:
            return SensorHealthResponse(
                status="unknown",
                note="No sample received; sensor health cannot be established.",
            )
        age = max(0.0, (datetime.now(timezone.utc) - record.received_at).total_seconds())
        readings = record.sensors.model_dump()
        channels = [name for name, value in readings.items() if value is not None]
        stale = age > self.settings.telemetry_stale_after_seconds
        states = dict(record.sensor_health)
        if not states:
            states = {name: "reported" if value is not None else "not_reported" for name, value in readings.items()}
        return SensorHealthResponse(
            status="stale" if stale else "no_channels" if not channels else "sample_received",
            data_origin=record.data_origin,
            device_id=record.device_id,
            last_sample_at=record.received_at,
            stale=stale,
            channels_received=channels,
            channel_states=states,
            sensor_heartbeats=record.sensor_heartbeats,
            note="Channel state is supplied by the source or simulator. No calibration ranges, self-test, or reliability score is inferred.",
        )
