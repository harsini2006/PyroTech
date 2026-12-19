from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="PYROTECH_",
        env_file=BACKEND_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "PyroTECH API"
    environment: Literal["development", "test", "production"] = "development"
    mode: Literal["simulation", "hardware"] = "simulation"
    host: str = "127.0.0.1"
    port: int = Field(default=8000, ge=1, le=65535)
    cors_origins: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:5174",
            "http://127.0.0.1:5174",
            "http://localhost:5175",
            "http://127.0.0.1:5175",
        ]
    )
    write_token: SecretStr = SecretStr("")
    database_path: Path = BACKEND_ROOT / "data" / "pyrotech-fastapi.sqlite3"
    heartbeat_interval_seconds: float = Field(default=5.0, gt=0, le=60)
    heartbeat_timeout_seconds: float = Field(default=20.0, gt=0, le=300)
    telemetry_stale_after_seconds: float = Field(default=15.0, gt=0, le=3600)
    simulation_tick_seconds: float = Field(default=1.0, ge=0.25, le=60)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
