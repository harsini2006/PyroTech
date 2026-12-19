from __future__ import annotations

from typing import Any

from app.hardware.base_adapter import BaseHardwareAdapter


class ArduinoAdapter(BaseHardwareAdapter):
    name = "arduino"

    def status(self) -> dict[str, Any]:
        return {
            "adapter": self.name,
            "adapter_ready": False,
            "connection_state": "unknown",
            "hardware_connected": None,
            "detail": "Serial transport is not implemented; no port was opened or probed.",
        }
