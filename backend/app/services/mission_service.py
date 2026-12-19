from __future__ import annotations

from app.core.state_manager import StateManager
from app.models.mission import MissionCreate, MissionRecord, MissionStatus


class MissionService:
    """Stores mission drafts only; no route starts or dispatches a robot."""

    def __init__(self, state: StateManager) -> None:
        self.state = state

    async def create_draft(self, payload: MissionCreate) -> MissionRecord:
        record = MissionRecord(
            mission_id=self.state.new_record_id(),
            name=payload.name,
            mission_type=payload.mission_type,
            status=MissionStatus.DRAFT,
            operator=payload.operator,
            notes=payload.notes,
            created_at=self.state.now(),
            execution_enabled=False,
        )
        await self.state.create_mission(record)
        return record

    async def list(self) -> list[MissionRecord]:
        return await self.state.list_missions()

    async def get(self, mission_id: str) -> MissionRecord | None:
        return await self.state.get_mission(mission_id)
