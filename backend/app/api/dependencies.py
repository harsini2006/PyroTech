from __future__ import annotations

import secrets

from fastapi import Header, HTTPException, Request, status

from app.services.container import ServiceContainer


def get_services(request: Request) -> ServiceContainer:
    return request.app.state.services


def require_write_token(
    request: Request,
    x_api_token: str | None = Header(default=None, alias="X-API-Token"),
) -> None:
    configured = get_services(request).settings.write_token.get_secret_value()
    if not configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Write endpoints are disabled until PYROTECH_WRITE_TOKEN is configured.",
        )
    if not x_api_token or not secrets.compare_digest(x_api_token, configured):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API token.")
