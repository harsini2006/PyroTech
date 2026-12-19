from __future__ import annotations

from datetime import datetime, timezone
from enum import StrEnum
from typing import Annotated

from pydantic import Field, field_validator, model_validator

from app.models.base import ApiModel


class IncidentCategory(StrEnum):
    FIRE = "fire"
    WILDFIRE = "wildfire"
    SMOKE = "smoke"
    GAS_LEAK = "gas_leak"
    HAZMAT = "hazmat"
    EXPLOSION = "explosion"
    ROAD_ACCIDENT = "road_accident"
    MEDICAL = "medical"
    FLOOD = "flood"
    EARTHQUAKE = "earthquake"
    LANDSLIDE = "landslide"
    STRUCTURAL_COLLAPSE = "structural_collapse"
    SENSOR_REVIEW = "sensor_review"
    OTHER = "other"


class IncidentCreate(ApiModel):
    category: IncidentCategory
    title: Annotated[str, Field(min_length=1, max_length=160)]
    description: Annotated[str | None, Field(max_length=2000)] = None
    device_id: Annotated[str | None, Field(max_length=64)] = None
    occurred_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    latitude: Annotated[float | None, Field(ge=-90, le=90, allow_inf_nan=False)] = None
    longitude: Annotated[float | None, Field(ge=-180, le=180, allow_inf_nan=False)] = None
    evidence: dict[str, str | float | int | bool | None] = Field(default_factory=dict)

    @model_validator(mode="after")
    def coordinate_pair(self) -> IncidentCreate:
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be provided together.")
        return self

    @field_validator("occurred_at")
    @classmethod
    def timestamp_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value


class IncidentRecord(ApiModel):
    incident_id: str
    category: IncidentCategory
    title: str
    description: str | None = None
    device_id: str | None = None
    occurred_at: datetime
    recorded_at: datetime
    latitude: float | None = None
    longitude: float | None = None
    evidence: dict[str, str | float | int | bool | None] = Field(default_factory=dict)
    data_origin: str
