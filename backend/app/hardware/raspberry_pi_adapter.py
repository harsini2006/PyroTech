from __future__ import annotations

from typing import Any

from app.hardware.base_adapter import BaseHardwareAdapter


class RaspberryPiAdapter(BaseHardwareAdapter):
    name = "raspberry_pi"

    def status(self) -> dict[str, Any]:
        return {
            "adapter": self.name,
            "adapter_ready": False,
            "connection_state": "unknown",
            "hardware_connected": None,
            "detail": "Camera/YOLO transport is not implemented; no device was probed.",
        }
