from __future__ import annotations

from typing import Any

from app.hardware.base_adapter import BaseHardwareAdapter


class MockAdapter(BaseHardwareAdapter):
    name = "mock"

    def status(self) -> dict[str, Any]:
        return {
            "adapter": self.name,
            "adapter_ready": True,
            "connection_state": "not_applicable",
            "hardware_connected": None,
            "sample_policy": "No readings are generated. Simulation samples must be explicitly submitted.",
        }
