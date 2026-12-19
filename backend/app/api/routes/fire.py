from __future__ import annotations

from fastapi import APIRouter, Request

from app.api.dependencies import get_services

router = APIRouter(prefix="/fire", tags=["fire intelligence"])


@router.get("/assessment")
async def fire_assessment(request: Request) -> dict[str, object]:
    return await get_services(request).fire.current()
