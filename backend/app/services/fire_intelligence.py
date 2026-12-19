from __future__ import annotations

from typing import Any

from app.core.state_manager import StateManager


class FireIntelligenceService:
    """Exposes evidence inputs without inventing a fusion formula or conclusion."""

    def __init__(self, state: StateManager) -> None:
        self.state = state

    async def current(self) -> dict[str, Any]:
        telemetry = await self.state.latest_telemetry()
        if telemetry is None:
            return {
                "status": "no_data",
                "data_origin": None,
                "visual_detections": [],
                "sensor_inputs": None,
                "overall_assessment": None,
                "recommended_action": None,
                "explanation": "No telemetry has been received; no fire assessment was performed.",
            }
        sensor_inputs = telemetry.sensors.model_dump(mode="json", by_alias=True, exclude_none=True)
        if not sensor_inputs and not telemetry.detections:
            return {
                "status": "no_channels_reported",
                "data_origin": telemetry.data_origin,
                "captured_at": telemetry.captured_at,
                "visual_detections": [],
                "sensor_inputs": {},
                "overall_assessment": None,
                "recommended_action": None,
                "explanation": "A telemetry event was received but contains no sensor channels or visual detections; no fire assessment was performed.",
            }
        return {
            "status": "inputs_received_assessment_not_implemented",
            "data_origin": telemetry.data_origin,
            "captured_at": telemetry.captured_at,
            "visual_detections": [d.model_dump(mode="json", by_alias=True) for d in telemetry.detections],
            "sensor_inputs": sensor_inputs,
            "overall_assessment": None,
            "recommended_action": None,
            "explanation": (
                "Inputs are exposed for operator review only. No sensor-fusion policy, "
                "thresholds, or aggregate confidence formula is configured."
            ),
        }
