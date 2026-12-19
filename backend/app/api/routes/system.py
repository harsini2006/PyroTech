from __future__ import annotations

import secrets
import time

from fastapi import APIRouter, Depends, Request

from app.api.dependencies import get_services, require_write_token
from app.models.telemetry import TelemetryRecord

router = APIRouter(prefix="/system", tags=["system"])


@router.post("/ws-ticket", dependencies=[Depends(require_write_token)])
def create_websocket_ticket(request: Request) -> dict[str, object]:
    ticket = secrets.token_urlsafe(32)
    expires_at = time.monotonic() + 30
    tickets: dict[str, float] = request.app.state.ws_tickets
    now = time.monotonic()
    for existing, expiry in list(tickets.items()):
        if expiry <= now:
            tickets.pop(existing, None)
    tickets[ticket] = expires_at
    return {"ticket": ticket, "expires_in_seconds": 30, "single_use": True}


@router.get("/health")
async def health(request: Request) -> dict[str, str | bool]:
    services = get_services(request)
    return {"ok": services.store.ping(), "service": "pyrotech-fastapi"}


@router.get("/status")
async def system_status(request: Request) -> dict[str, object]:
    services = get_services(request)
    latest: TelemetryRecord | None = await services.state.latest_telemetry()
    return {
        "service": "pyrotech-fastapi",
        "mode": services.settings.mode,
        "database": "ready" if services.store.ping() else "unavailable",
        "telemetry_available": latest is not None,
        "latest_data_origin": latest.data_origin if latest else None,
        "robot": services.devices.status().model_dump(mode="json", by_alias=True),
        "physical_commands_enabled": False,
    }
