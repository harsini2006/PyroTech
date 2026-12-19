from __future__ import annotations

from app.config import Settings


class CameraService:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def status(self) -> dict[str, object]:
        return {
            "mode": self.settings.mode,
            "status": "unavailable",
            "frames_received": False,
            "stream_url": None,
            "detail": "No camera adapter or video stream is configured; no frames are fabricated.",
        }
