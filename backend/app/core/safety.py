from __future__ import annotations


class SafetyInterlockError(RuntimeError):
    """Raised when code attempts a physical action without implemented interlocks."""


def require_physical_control_enabled() -> None:
    """Physical actuator control is intentionally disabled in this backend."""
    raise SafetyInterlockError(
        "Physical actuator commands are not implemented. No command was sent."
    )


def physical_control_status() -> dict[str, object]:
    return {
        "enabled": False,
        "interlocks_configured": False,
        "hardware_acknowledgement_available": False,
        "emergency_stop_endpoint_available": False,
        "status": "not_implemented",
    }
