from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Request

from app.api.dependencies import get_services
from app.core.safety import physical_control_status

router = APIRouter(prefix="/diagnostics", tags=["diagnostics"])


@router.get("")
def diagnostics(request: Request) -> dict[str, object]:
    services = get_services(request)
    try:
        database_ok = services.store.ping()
        database_error = None
    except Exception as error:  # Keep diagnostics available when storage is unhealthy.
        database_ok = False
        database_error = type(error).__name__
    return {
        "checked_at": datetime.now(timezone.utc),
        "mode": services.settings.mode,
        "database": {"available": database_ok, "error_type": database_error},
        "adapters": services.devices.adapter_diagnostics(),
        "camera": services.camera.status(),
        "safety": physical_control_status(),
    }
