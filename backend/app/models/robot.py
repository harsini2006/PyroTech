from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import Field, field_validator

from app.models.base import ApiModel


class ConnectionState(StrEnum):
    NOT_APPLICABLE = "not_applicable"
    UNKNOWN = "unknown"
    CONNECTED = "connected"
    STALE = "stale"
    UNAVAILABLE = "unavailable"


ComponentState = Literal["ready", "degraded", "error", "unknown"]
KnownComponent = Literal["arduino", "raspberry_pi", "camera", "motors", "pump"]


class HeartbeatIn(ApiModel):
    device_id: Annotated[str, Field(min_length=1, max_length=64)]
    components: dict[KnownComponent, ComponentState] = Field(default_factory=dict)

    @field_validator("components")
    @classmethod
    def limit_component_count(cls, value: dict[str, str]) -> dict[str, str]:
        if len(value) > 8:
            raise ValueError("At most 8 component states may be reported.")
        return value


class RobotStatus(ApiModel):
    mode: str
    adapter: str
    connection_state: ConnectionState
    hardware_connected: bool | None = None
    heartbeat_at: datetime | None = None
    heartbeat_age_seconds: float | None = None
    reported_components: dict[str, str] = Field(default_factory=dict)
    physical_commands_enabled: bool = False
    note: str


class RobotSafetyStatus(ApiModel):
    physical_commands_enabled: bool = False
    interlocks_configured: bool = False
    hardware_acknowledgement_available: bool = False
    emergency_stop_endpoint_available: bool = False
    status: str = "not_implemented"
    note: str = "No physical actuator control is implemented in this backend."
