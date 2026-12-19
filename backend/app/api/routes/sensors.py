from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.api.dependencies import get_services, require_write_token
from app.models.robot import HeartbeatIn
from app.models.telemetry import DataOrigin, SensorHealthResponse, TelemetryIn, TelemetryLatestResponse, TelemetryRecord

router = APIRouter(prefix="/sensors", tags=["sensors"])
simulation_router = APIRouter(prefix="/simulation", tags=["simulation"])


@router.get("/latest", response_model=TelemetryLatestResponse)
async def latest_sensor_sample(request: Request) -> TelemetryLatestResponse:
    return await get_services(request).sensors.latest()


@router.get("/health", response_model=SensorHealthResponse)
async def sensor_health(request: Request) -> SensorHealthResponse:
    return await get_services(request).sensors.health()


@router.post("/telemetry", response_model=TelemetryRecord, dependencies=[Depends(require_write_token)])
async def ingest_hardware_telemetry(payload: TelemetryIn, request: Request) -> TelemetryRecord:
    services = get_services(request)
    if services.settings.mode != "hardware":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Hardware telemetry is disabled in simulation mode.",
        )
    record = TelemetryRecord(
        sample_id=services.state.new_record_id(),
        device_id=payload.device_id,
        captured_at=payload.captured_at,
        received_at=services.state.now(),
        sequence=payload.sequence,
        data_origin=DataOrigin.HARDWARE_REPORTED,
        sensors=payload.sensors,
        detections=payload.detections,
    )
    await services.state.record_telemetry(record)
    await services.devices.record_heartbeat(HeartbeatIn(device_id=payload.device_id))
    return record


@simulation_router.post("/telemetry", response_model=TelemetryRecord, dependencies=[Depends(require_write_token)])
async def inject_explicit_simulation_sample(payload: TelemetryIn, request: Request) -> TelemetryRecord:
    services = get_services(request)
    try:
        return await services.simulation.accept_sample(payload)
    except RuntimeError as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
