from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.api.dependencies import get_services, require_write_token
from app.models.simulation import (
    ScenarioChangeRequest,
    SimulationConfigUpdate,
    SimulationStartRequest,
    SimulationStatus,
)

router = APIRouter(prefix="/simulation", tags=["simulation engine"])


def _control_error(error: RuntimeError) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error))


@router.get("/status", response_model=SimulationStatus)
async def simulation_status(request: Request) -> SimulationStatus:
    return await get_services(request).simulation.status()


@router.get("/scenarios")
def list_scenarios(request: Request):
    return {"scenarios": get_services(request).simulation.catalogue()}


@router.post("/start", response_model=SimulationStatus, dependencies=[Depends(require_write_token)])
async def start_simulation(request: Request, payload: SimulationStartRequest | None = None) -> SimulationStatus:
    try:
        return await get_services(request).simulation.start(payload.scenario if payload else None)
    except RuntimeError as error:
        raise _control_error(error) from error


@router.post("/stop", response_model=SimulationStatus, dependencies=[Depends(require_write_token)])
async def stop_simulation(request: Request) -> SimulationStatus:
    try:
        return await get_services(request).simulation.stop()
    except RuntimeError as error:
        raise _control_error(error) from error


@router.post("/pause", response_model=SimulationStatus, dependencies=[Depends(require_write_token)])
async def pause_simulation(request: Request) -> SimulationStatus:
    try:
        return await get_services(request).simulation.pause()
    except RuntimeError as error:
        raise _control_error(error) from error


@router.post("/resume", response_model=SimulationStatus, dependencies=[Depends(require_write_token)])
async def resume_simulation(request: Request) -> SimulationStatus:
    try:
        return await get_services(request).simulation.resume()
    except RuntimeError as error:
        raise _control_error(error) from error


@router.post("/reset", response_model=SimulationStatus, dependencies=[Depends(require_write_token)])
async def reset_simulation(request: Request) -> SimulationStatus:
    try:
        return await get_services(request).simulation.reset()
    except RuntimeError as error:
        raise _control_error(error) from error


@router.post("/scenario", response_model=SimulationStatus, dependencies=[Depends(require_write_token)])
async def change_scenario(payload: ScenarioChangeRequest, request: Request) -> SimulationStatus:
    try:
        return await get_services(request).simulation.change_scenario(payload)
    except RuntimeError as error:
        raise _control_error(error) from error


@router.post("/config", response_model=SimulationStatus, dependencies=[Depends(require_write_token)])
async def configure_simulation(payload: SimulationConfigUpdate, request: Request) -> SimulationStatus:
    try:
        return await get_services(request).simulation.configure(payload)
    except RuntimeError as error:
        raise _control_error(error) from error
