from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.api.dependencies import get_services, require_write_token
from app.models.robot import HeartbeatIn, RobotSafetyStatus, RobotStatus

router = APIRouter(prefix="/robot", tags=["robot"])


@router.get("/status", response_model=RobotStatus)
def robot_status(request: Request) -> RobotStatus:
    return get_services(request).devices.status()


@router.get("/safety", response_model=RobotSafetyStatus)
def robot_safety_status() -> RobotSafetyStatus:
    return RobotSafetyStatus()


@router.post("/heartbeat", response_model=RobotStatus, dependencies=[Depends(require_write_token)])
async def receive_device_heartbeat(payload: HeartbeatIn, request: Request) -> RobotStatus:
    services = get_services(request)
    if services.settings.mode != "hardware":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Physical device heartbeats are disabled in simulation mode.",
        )
    return await services.devices.record_heartbeat(payload)
