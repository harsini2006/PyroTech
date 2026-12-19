from __future__ import annotations

from fastapi import APIRouter, Depends, Request, status

from app.api.dependencies import get_services, require_write_token
from app.models.incidents import IncidentCreate, IncidentRecord

router = APIRouter(prefix="/incidents", tags=["incidents"])


@router.get("")
async def list_incidents(request: Request) -> dict[str, list[IncidentRecord]]:
    return {"incidents": await get_services(request).state.list_incidents()}


@router.post("", response_model=IncidentRecord, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_write_token)])
async def record_operator_incident(payload: IncidentCreate, request: Request) -> IncidentRecord:
    services = get_services(request)
    record = IncidentRecord(
        incident_id=services.state.new_record_id(),
        category=payload.category,
        title=payload.title,
        description=payload.description,
        device_id=payload.device_id,
        occurred_at=payload.occurred_at,
        recorded_at=services.state.now(),
        latitude=payload.latitude,
        longitude=payload.longitude,
        evidence=payload.evidence,
        data_origin="OPERATOR_REPORTED",
    )
    await services.state.create_incident(record)
    return record
