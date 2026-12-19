from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any


class BaseHardwareAdapter(ABC):
    """Replaceable read-only device adapter contract; no actuator methods are defined."""

    name: str

    @abstractmethod
    def status(self) -> dict[str, Any]:
        """Return adapter readiness without inferring physical connectivity."""
        raise NotImplementedError
