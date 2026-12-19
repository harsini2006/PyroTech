from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.api.dependencies import get_services, require_write_token
from app.models.mission import MissionCreate, MissionListResponse, MissionRecord

router = APIRouter(prefix="/missions", tags=["missions"])


@router.get("", response_model=MissionListResponse)
async def list_missions(request: Request) -> MissionListResponse:
    services = get_services(request)
    return MissionListResponse(missions=await services.missions.list(), execution_enabled=False)


@router.post("", response_model=MissionRecord, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_write_token)])
async def create_mission_draft(payload: MissionCreate, request: Request) -> MissionRecord:
    return await get_services(request).missions.create_draft(payload)


@router.get("/{mission_id}", response_model=MissionRecord)
async def get_mission(mission_id: str, request: Request) -> MissionRecord:
    record = await get_services(request).missions.get(mission_id)
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mission not found.")
    return record
