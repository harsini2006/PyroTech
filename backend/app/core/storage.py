from __future__ import annotations

import sqlite3
from pathlib import Path

from app.models.incidents import IncidentRecord
from app.models.mission import MissionRecord
from app.models.telemetry import TelemetryRecord


class SQLiteStore:
    """Small local store; sensor samples are stored only when explicitly ingested."""

    SCHEMA_VERSION = 1
    TELEMETRY_RETENTION_LIMIT = 10_000

    def __init__(self, path: Path) -> None:
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.initialize()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=5.0)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA busy_timeout = 5000")
        return connection

    def initialize(self) -> None:
        with self._connect() as connection:
            version = int(connection.execute("PRAGMA user_version").fetchone()[0])
            if version > self.SCHEMA_VERSION:
                raise RuntimeError(f"Database schema {version} is newer than supported schema {self.SCHEMA_VERSION}.")
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS telemetry_samples (
                    sample_id TEXT PRIMARY KEY,
                    device_id TEXT NOT NULL,
                    captured_at TEXT NOT NULL,
                    received_at TEXT NOT NULL,
                    data_origin TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS telemetry_received_idx
                    ON telemetry_samples(received_at DESC);
                CREATE TABLE IF NOT EXISTS incidents (
                    incident_id TEXT PRIMARY KEY,
                    occurred_at TEXT NOT NULL,
                    recorded_at TEXT NOT NULL,
                    data_origin TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS incidents_recorded_idx
                    ON incidents(recorded_at DESC);
                CREATE TABLE IF NOT EXISTS missions (
                    mission_id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS missions_created_idx
                    ON missions(created_at DESC);
                """
            )
            connection.execute(f"PRAGMA user_version = {self.SCHEMA_VERSION}")

    def ping(self) -> bool:
        with self._connect() as connection:
            return connection.execute("SELECT 1").fetchone()[0] == 1

    def save_telemetry(self, record: TelemetryRecord) -> None:
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO telemetry_samples (sample_id, device_id, captured_at, received_at, data_origin, payload_json) VALUES (?, ?, ?, ?, ?, ?)",
                (
                    record.sample_id,
                    record.device_id,
                    record.captured_at.isoformat(),
                    record.received_at.isoformat(),
                    str(record.data_origin),
                    record.model_dump_json(),
                ),
            )
            connection.execute(
                "DELETE FROM telemetry_samples WHERE sample_id NOT IN "
                "(SELECT sample_id FROM telemetry_samples ORDER BY received_at DESC LIMIT ?)",
                (self.TELEMETRY_RETENTION_LIMIT,),
            )

    def latest_telemetry(self, exclude_data_origin: str | None = None) -> TelemetryRecord | None:
        with self._connect() as connection:
            if exclude_data_origin is None:
                row = connection.execute(
                    "SELECT payload_json FROM telemetry_samples ORDER BY received_at DESC LIMIT 1"
                ).fetchone()
            else:
                row = connection.execute(
                    "SELECT payload_json FROM telemetry_samples WHERE data_origin != ? ORDER BY received_at DESC LIMIT 1",
                    (exclude_data_origin,),
                ).fetchone()
        return TelemetryRecord.model_validate_json(row["payload_json"]) if row else None

    def delete_simulated_telemetry(self) -> int:
        with self._connect() as connection:
            result = connection.execute(
                "DELETE FROM telemetry_samples WHERE data_origin = 'SIMULATED'"
            )
            return result.rowcount

    def save_incident(self, record: IncidentRecord) -> None:
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO incidents (incident_id, occurred_at, recorded_at, data_origin, payload_json) VALUES (?, ?, ?, ?, ?)",
                (record.incident_id, record.occurred_at.isoformat(), record.recorded_at.isoformat(), record.data_origin, record.model_dump_json()),
            )

    def list_incidents(self, limit: int = 200) -> list[IncidentRecord]:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT payload_json FROM incidents ORDER BY recorded_at DESC LIMIT ?", (limit,)
            ).fetchall()
        return [IncidentRecord.model_validate_json(row["payload_json"]) for row in rows]

    def save_mission(self, record: MissionRecord) -> None:
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO missions (mission_id, created_at, payload_json) VALUES (?, ?, ?)",
                (record.mission_id, record.created_at.isoformat(), record.model_dump_json()),
            )

    def list_missions(self, limit: int = 200) -> list[MissionRecord]:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT payload_json FROM missions ORDER BY created_at DESC LIMIT ?", (limit,)
            ).fetchall()
        return [MissionRecord.model_validate_json(row["payload_json"]) for row in rows]

    def get_mission(self, mission_id: str) -> MissionRecord | None:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT payload_json FROM missions WHERE mission_id = ?", (mission_id,)
            ).fetchone()
        return MissionRecord.model_validate_json(row["payload_json"]) if row else None
