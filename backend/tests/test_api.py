from __future__ import annotations

import json
from pathlib import Path
import time

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.config import Settings
from app.main import create_app

WRITE_TOKEN = "test-token-for-api-suite"


@pytest.fixture
def make_client(tmp_path: Path):
    clients: list[TestClient] = []

    def _make(mode: str = "simulation", **overrides) -> TestClient:
        settings_values = {
            "environment": "test",
            "mode": mode,
            "write_token": SecretStr(WRITE_TOKEN),
            "database_path": tmp_path / f"{mode}.sqlite3",
            "log_level": "ERROR",
        }
        settings_values.update(overrides)
        settings = Settings(
            **settings_values,
        )
        client = TestClient(create_app(settings))
        client.__enter__()
        clients.append(client)
        return client

    yield _make
    for client in reversed(clients):
        client.__exit__(None, None, None)


def auth_headers() -> dict[str, str]:
    return {"X-API-Token": WRITE_TOKEN}


def sample_payload() -> dict[str, object]:
    return {
        "deviceId": "SIM-UNIT-01",
        "capturedAt": "2026-12-19T10:30:00Z",
        "sequence": 7,
        "sensors": {"flameLeft": 0.21, "mq2": 385, "dhtTemperature": 24.5},
        "detections": [{"className": "fire", "modelConfidence": 0.74}],
    }


def test_app_starts_and_reports_no_sensor_sample_or_hardware_connection(make_client) -> None:
    client = make_client()
    status = client.get("/api/system/status").json()
    latest = client.get("/api/sensors/latest").json()
    robot = client.get("/api/robot/status").json()
    fire = client.get("/api/fire/assessment").json()

    assert client.get("/api/system/health").status_code == 200
    assert status["mode"] == "simulation"
    assert status["telemetry_available"] is False
    assert latest == {
        "available": False,
        "telemetry": None,
        "message": "No sensor sample has been received. No reading is being synthesized.",
    }
    assert robot["hardwareConnected"] is None
    assert robot["connectionState"] == "not_applicable"
    assert robot["physicalCommandsEnabled"] is False
    assert fire["status"] == "no_data"
    assert fire["overall_assessment"] is None


def test_simulation_samples_are_explicit_and_labeled(make_client) -> None:
    client = make_client()
    denied = client.post("/api/simulation/telemetry", json=sample_payload())
    assert denied.status_code == 401

    response = client.post(
        "/api/simulation/telemetry", json=sample_payload(), headers=auth_headers()
    )
    assert response.status_code == 200
    assert response.json()["dataOrigin"] == "SIMULATED"

    latest = client.get("/api/sensors/latest").json()
    assert latest["available"] is True
    assert latest["telemetry"]["sensors"]["mq2"] == 385
    assert latest["telemetry"]["dataOrigin"] == "SIMULATED"
    assessment = client.get("/api/fire/assessment").json()
    assert assessment["overall_assessment"] is None
    assert "aggregate confidence formula" in assessment["explanation"].lower()


def test_invalid_sensor_payload_is_rejected_without_storing_a_sample(make_client) -> None:
    client = make_client()
    bad = sample_payload()
    bad["sensors"] = {"mq2": float("nan")}
    response = client.post(
        "/api/simulation/telemetry",
        content=json.dumps(bad, allow_nan=True),
        headers={**auth_headers(), "Content-Type": "application/json"},
    )
    assert response.status_code == 422
    assert client.get("/api/sensors/latest").json()["available"] is False


def test_simulation_mode_does_not_accept_hardware_heartbeat_or_sensor_posts(make_client) -> None:
    client = make_client()
    heartbeat = client.post(
        "/api/robot/heartbeat",
        json={"deviceId": "UNO-01", "components": {"arduino": "ready"}},
        headers=auth_headers(),
    )
    hardware_sample = client.post(
        "/api/sensors/telemetry", json=sample_payload(), headers=auth_headers()
    )
    assert heartbeat.status_code == 409
    assert hardware_sample.status_code == 409
    assert client.get("/api/robot/status").json()["hardwareConnected"] is None


def test_hardware_mode_only_reports_connected_after_authenticated_heartbeat(make_client) -> None:
    client = make_client("hardware", heartbeat_timeout_seconds=0.05)
    before = client.get("/api/robot/status").json()
    assert before["connectionState"] == "unknown"
    assert before["hardwareConnected"] is None

    heartbeat = client.post(
        "/api/robot/heartbeat",
        json={"deviceId": "PYROTECH-01", "components": {"arduino": "ready"}},
        headers=auth_headers(),
    )
    assert heartbeat.status_code == 200
    assert heartbeat.json()["connectionState"] == "connected"
    assert heartbeat.json()["reportedComponents"] == {"arduino": "ready"}
    assert heartbeat.json()["physicalCommandsEnabled"] is False
    time.sleep(0.07)
    stale = client.get("/api/robot/status").json()
    assert stale["connectionState"] == "stale"
    assert stale["hardwareConnected"] is False

    sensor_post = client.post(
        "/api/sensors/telemetry", json=sample_payload(), headers=auth_headers()
    )
    assert sensor_post.status_code == 200
    assert sensor_post.json()["dataOrigin"] == "HARDWARE_REPORTED"


def test_missions_are_drafts_only_and_have_no_start_command(make_client) -> None:
    client = make_client()
    response = client.post(
        "/api/missions",
        json={"name": "Perimeter review", "missionType": "reconnaissance"},
        headers=auth_headers(),
    )
    assert response.status_code == 201
    assert response.json()["status"] == "draft"
    assert response.json()["executionEnabled"] is False
    assert client.get("/api/missions").json()["missions"][0]["name"] == "Perimeter review"
    assert client.post("/api/robot/commands", json={}, headers=auth_headers()).status_code == 404


def test_incidents_are_operator_reported_and_persisted(make_client) -> None:
    client = make_client()
    response = client.post(
        "/api/incidents",
        json={
            "category": "sensor_review",
            "title": "Operator review required",
            "latitude": 23.7,
            "longitude": 90.4,
            "evidence": {"source": "operator"},
        },
        headers=auth_headers(),
    )
    assert response.status_code == 201
    assert response.json()["dataOrigin"] == "OPERATOR_REPORTED"
    listing = client.get("/api/incidents").json()["incidents"]
    assert listing[0]["category"] == "sensor_review"


def test_websocket_ticket_is_short_lived_and_events_broadcast(make_client) -> None:
    client = make_client()
    ticket = client.post("/api/system/ws-ticket", headers=auth_headers()).json()["ticket"]

    with client.websocket_connect(f"/ws/events?ticket={ticket}") as websocket:
        ready = websocket.receive_json()
        assert ready["type"] == "connection.ready"
        client.post(
            "/api/simulation/telemetry", json=sample_payload(), headers=auth_headers()
        )
        event = websocket.receive_json()
        assert event["type"] == "telemetry.sample"
        assert event["data"]["dataOrigin"] == "SIMULATED"

    # Tickets are one-use; a consumed ticket cannot establish another socket.
    with pytest.raises(Exception):
        with client.websocket_connect(f"/ws/events?ticket={ticket}"):
            pass
