from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Annotated

from pydantic import Field

from app.models.base import ApiModel


class MissionType(StrEnum):
    RECONNAISSANCE = "reconnaissance"
    INSPECTION = "inspection"
    OPERATOR_DEFINED = "operator_defined"


class MissionStatus(StrEnum):
    DRAFT = "draft"


class MissionCreate(ApiModel):
    name: Annotated[str, Field(min_length=1, max_length=120)]
    mission_type: MissionType = MissionType.OPERATOR_DEFINED
    operator: Annotated[str | None, Field(max_length=80)] = None
    notes: Annotated[str | None, Field(max_length=1000)] = None


class MissionRecord(ApiModel):
    mission_id: str
    name: str
    mission_type: MissionType
    status: MissionStatus = MissionStatus.DRAFT
    operator: str | None = None
    notes: str | None = None
    created_at: datetime
    execution_enabled: bool = False
    note: str = "Draft record only; creating a mission does not start the robot."


class MissionListResponse(ApiModel):
    missions: list[MissionRecord]
    execution_enabled: bool = False
