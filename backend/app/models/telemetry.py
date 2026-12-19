from __future__ import annotations

import math
from datetime import datetime, timezone
from enum import StrEnum
from typing import Annotated

from pydantic import Field, ValidationInfo, field_validator, model_validator

from app.models.base import ApiModel
from app.models.simulation import CameraState, RobotPosition, ScenarioName


class DataOrigin(StrEnum):
    SIMULATED = "SIMULATED"
    HARDWARE_REPORTED = "HARDWARE_REPORTED"


FiniteFloat = Annotated[float, Field(allow_inf_nan=False)]


class SensorReadings(ApiModel):
    flame_left: FiniteFloat | None = None
    flame_center: FiniteFloat | None = None
    flame_right: FiniteFloat | None = None
    mq2: FiniteFloat | None = None
    dht_temperature: FiniteFloat | None = None
    humidity: FiniteFloat | None = None
    ds18b20: FiniteFloat | None = None
    ultrasonic_distance_cm: FiniteFloat | None = None
    water_tank_level_percent: FiniteFloat | None = None
    float_switch_state: bool | None = None
    battery_voltage: FiniteFloat | None = None

    def has_readings(self) -> bool:
        return any(value is not None for value in self.model_dump().values())

    @field_validator("humidity")
    @classmethod
    def humidity_bounds(cls, value: float | None) -> float | None:
        if value is not None and not 0 <= value <= 100:
            raise ValueError("humidity must be between 0 and 100 percent.")
        return value

    @field_validator("water_tank_level_percent")
    @classmethod
    def tank_level_bounds(cls, value: float | None) -> float | None:
        if value is not None and not 0 <= value <= 100:
            raise ValueError("water tank level must be between 0 and 100 percent.")
        return value

    @field_validator(
        "flame_left", "flame_center", "flame_right", "mq2", "dht_temperature",
        "ds18b20", "ultrasonic_distance_cm", "battery_voltage",
    )
    @classmethod
    def finite_values(cls, value: float | None, info: ValidationInfo) -> float | None:
        if value is not None and not math.isfinite(value):
            raise ValueError("sensor readings must be finite numbers.")
        if value is not None and value < 0 and info.field_name in {"ultrasonic_distance_cm", "battery_voltage"}:
            raise ValueError(f"{info.field_name} cannot be negative.")
        if value == 0 and info.field_name == "battery_voltage":
            raise ValueError("battery_voltage must be greater than zero.")
        return value


class VisualDetection(ApiModel):
    class_name: Annotated[str, Field(min_length=1, max_length=64)]
    model_confidence: Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
    observed_at: datetime | None = None

    @field_validator("observed_at")
    @classmethod
    def detection_timestamp_timezone(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value


class TelemetryIn(ApiModel):
    device_id: Annotated[str, Field(min_length=1, max_length=64)]
    captured_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    sequence: Annotated[int | None, Field(ge=0)] = None
    sensors: SensorReadings
    detections: Annotated[list[VisualDetection], Field(max_length=32)] = Field(default_factory=list)

    @model_validator(mode="after")
    def require_a_reading(self) -> TelemetryIn:
        if not self.sensors.has_readings():
            raise ValueError("At least one sensor reading is required.")
        return self

    @field_validator("captured_at")
    @classmethod
    def capture_timestamp_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value


class TelemetryRecord(ApiModel):
    sample_id: str
    device_id: str
    captured_at: datetime
    received_at: datetime
    sequence: int | None = None
    data_origin: DataOrigin
    sensors: SensorReadings
    detections: list[VisualDetection] = Field(default_factory=list)
    is_stale: bool = False
    scenario: ScenarioName | None = None
    simulation_tick: int | None = None
    sensor_health: dict[str, str] = Field(default_factory=dict)
    sensor_heartbeats: dict[str, datetime | None] = Field(default_factory=dict)
    camera_state: CameraState | None = None
    component_states: dict[str, str] = Field(default_factory=dict)
    robot_position: RobotPosition | None = None
    movement_state: str | None = None
    mission_phase: str | None = None
    simulation_notes: list[str] = Field(default_factory=list)


class TelemetryLatestResponse(ApiModel):
    available: bool
    telemetry: TelemetryRecord | None = None
    message: str


class SensorHealthResponse(ApiModel):
    status: str
    data_origin: DataOrigin | None = None
    device_id: str | None = None
    last_sample_at: datetime | None = None
    stale: bool | None = None
    channels_received: list[str] = Field(default_factory=list)
    channel_states: dict[str, str] = Field(default_factory=dict)
    sensor_heartbeats: dict[str, datetime | None] = Field(default_factory=dict)
    note: str
