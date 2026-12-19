from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from starlette.websockets import WebSocketDisconnect

from app.config import Settings
from app.main import create_app
from app.models.simulation import ScenarioName, SimulationOverrides
from app.services.scenario_manager import ScenarioManager

WRITE_TOKEN = "simulation-test-token"
FIXED_TIME = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)


@pytest.fixture
def simulation_client(tmp_path: Path):
    settings = Settings(
        environment="test",
        mode="simulation",
        write_token=SecretStr(WRITE_TOKEN),
        database_path=tmp_path / "scenario-test.sqlite3",
        simulation_tick_seconds=0.25,
        log_level="ERROR",
    )
    with TestClient(create_app(settings)) as client:
        yield client


SCENARIO_EXPECTATIONS = {
    ScenarioName.NORMAL: ("flame_center", 0.07, "IDLE"),
    ScenarioName.POSSIBLE_FIRE: ("flame_center", 0.82, "SIMULATED_SEARCHING"),
    ScenarioName.SMOKE_DETECTED: ("mq2", 760.0, "SIMULATED_ASSESSING"),
    ScenarioName.CONFLICTING_EVIDENCE: ("flame_center", 0.91, "SIMULATED_HOLD_FOR_OPERATOR_REVIEW"),
    ScenarioName.SENSOR_FAILURE: ("flame_left", 0.08, "SIMULATED_SAFE_HOLD_SENSOR_FAULT"),
    ScenarioName.CAMERA_FAILURE: ("flame_center", 0.07, "SIMULATED_SAFE_HOLD_CAMERA_FAULT"),
    ScenarioName.LOW_BATTERY: ("battery_voltage", 10.8, "SIMULATED_RETURN_RECOMMENDED"),
    ScenarioName.LOW_WATER: ("water_tank_level_percent", 24.0, "SIMULATED_REFILL_RECOMMENDED"),
    ScenarioName.EMERGENCY_STOP: ("flame_center", 0.07, "EMERGENCY_STOP_SIMULATED"),
    ScenarioName.POST_RESPONSE_VERIFICATION: ("flame_center", 0.04, "SIMULATED_VERIFYING"),
}


@pytest.mark.parametrize("scenario", list(ScenarioName))
def test_every_named_scenario_has_its_defined_input_and_mission_phase(scenario: ScenarioName) -> None:
    manager = ScenarioManager(tick_interval_seconds=1.0)
    manager.select(scenario)
    frame = manager.generate_frame(FIXED_TIME)
    sensor_name, expected_value, expected_phase = SCENARIO_EXPECTATIONS[scenario]

    assert frame["tick"] == 0
    assert getattr(frame["sensors"], sensor_name) == expected_value
    assert frame["mission_phase"] == expected_phase
    assert frame["sensor_health"]
    assert frame["sensor_heartbeats"]


def test_scenario_catalog_has_expected_input_output_contract_for_all_ten() -> None:
    manager = ScenarioManager(tick_interval_seconds=1.0)
    catalogue = manager.catalogue()

    assert {item.scenario for item in catalogue} == set(ScenarioName)
    assert all(item.expected_inputs and item.expected_outputs for item in catalogue)
    assert all("SIMULATED" in " ".join(item.expected_outputs) for item in catalogue)


def test_fixed_seed_is_not_needed_scenario_outputs_are_reproducible() -> None:
    first = ScenarioManager(tick_interval_seconds=1.0)
    second = ScenarioManager(tick_interval_seconds=1.0)
    first.select(ScenarioName.POSSIBLE_FIRE)
    second.select(ScenarioName.POSSIBLE_FIRE)

    frame_a = first.generate_frame(FIXED_TIME)
    frame_b = second.generate_frame(FIXED_TIME)
    assert frame_a["sensors"].model_dump() == frame_b["sensors"].model_dump()
    assert [d.model_dump() for d in frame_a["detections"]] == [d.model_dump() for d in frame_b["detections"]]
    assert frame_a["robot_position"].model_dump() == frame_b["robot_position"].model_dump()
    assert frame_a["mission_phase"] == frame_b["mission_phase"]


def test_sensor_failure_camera_failure_and_arduino_disconnect_are_distinct() -> None:
    sensor_failure = ScenarioManager(tick_interval_seconds=1.0)
    sensor_failure.select(ScenarioName.SENSOR_FAILURE)
    sensor_frame = sensor_failure.generate_frame(FIXED_TIME)
    assert sensor_frame["sensors"].flame_right is None
    assert sensor_frame["sensor_health"]["flame_right"] == "failed"
    assert sensor_frame["sensor_heartbeats"]["flame_right"] is None
    assert sensor_frame["camera_state"] == "SIMULATED_CONNECTED"

    camera_failure = ScenarioManager(tick_interval_seconds=1.0)
    camera_failure.select(ScenarioName.CAMERA_FAILURE)
    camera_frame = camera_failure.generate_frame(FIXED_TIME)
    assert camera_frame["camera_state"] == "SIMULATED_DISCONNECTED"
    assert camera_frame["detections"] == []
    assert camera_frame["sensor_health"]["flame_left"] == "reporting"

    arduino_failure = ScenarioManager(tick_interval_seconds=1.0)
    arduino_failure.configure(SimulationOverrides(arduino_disconnected=True))
    arduino_frame = arduino_failure.generate_frame(FIXED_TIME)
    assert all(value is None for value in arduino_frame["sensors"].model_dump().values())
    assert set(arduino_frame["sensor_health"].values()) == {"unavailable"}
    assert arduino_frame["component_states"]["arduino"] == "SIMULATED_DISCONNECTED"


def test_configurable_overrides_and_deterministic_resource_curves() -> None:
    configured = ScenarioManager(tick_interval_seconds=1.0)
    configured.configure(SimulationOverrides(sensor_overrides={"flameCenter": 0.33, "floatSwitchState": True}))
    configured_frame = configured.generate_frame(FIXED_TIME)
    assert configured_frame["sensors"].flame_center == 0.33
    assert configured_frame["sensors"].float_switch_state is True

    battery = ScenarioManager(tick_interval_seconds=1.0)
    battery.select(ScenarioName.LOW_BATTERY)
    first = battery.generate_frame(FIXED_TIME)
    second = battery.generate_frame(FIXED_TIME)
    assert first["sensors"].battery_voltage == 10.8
    assert second["sensors"].battery_voltage == 10.75

    water = ScenarioManager(tick_interval_seconds=1.0)
    water.select(ScenarioName.LOW_WATER)
    water.generate_frame(FIXED_TIME)
    second_water = water.generate_frame(FIXED_TIME)
    assert second_water["sensors"].water_tank_level_percent == 21.5


def test_post_response_transition_is_simulation_only() -> None:
    manager = ScenarioManager(tick_interval_seconds=1.0)
    manager.select(ScenarioName.POST_RESPONSE_VERIFICATION)
    first = manager.generate_frame(FIXED_TIME)
    manager.generate_frame(FIXED_TIME)
    third = manager.generate_frame(FIXED_TIME)
    assert first["mission_phase"] == "SIMULATED_VERIFYING"
    assert third["mission_phase"] == "VERIFIED_IN_SIMULATION"
    assert any("not evidence" in note.lower() for note in third["notes"])
    assert third["component_states"]["pump"] == "SIMULATED_DISABLED"


def test_possible_fire_movement_halts_at_operator_review_transition() -> None:
    manager = ScenarioManager(tick_interval_seconds=1.0)
    manager.select(ScenarioName.POSSIBLE_FIRE)
    first = manager.generate_frame(FIXED_TIME)
    manager.generate_frame(FIXED_TIME)
    held = manager.generate_frame(FIXED_TIME)
    later = manager.generate_frame(FIXED_TIME)
    assert first["movement_state"] == "SIMULATED_APPROACH"
    assert held["mission_phase"] == "SIMULATED_HOLD_FOR_OPERATOR_REVIEW"
    assert held["movement_state"] == "SIMULATED_STATIONARY"
    assert later["robot_position"].model_dump() == held["robot_position"].model_dump()


def test_controls_stream_start_stop_change_and_reset_are_authenticated_and_deterministic(simulation_client: TestClient) -> None:
    client = simulation_client
    assert client.get("/api/simulation/status").json()["running"] is False
    assert client.get("/api/simulation/scenarios").status_code == 200
    assert client.post("/api/simulation/start").status_code == 401

    ticket = client.post("/api/system/ws-ticket", headers={"X-API-Token": WRITE_TOKEN}).json()["ticket"]
    with client.websocket_connect(f"/ws/events?ticket={ticket}") as websocket:
        assert websocket.receive_json()["type"] == "connection.ready"
        started = client.post("/api/simulation/start", headers={"X-API-Token": WRITE_TOKEN})
        assert started.status_code == 200
        started_event = websocket.receive_json()
        assert started_event["type"] == "simulation.started"
        sample_event = websocket.receive_json()
        assert sample_event["type"] == "telemetry.sample"
        assert sample_event["data"]["dataOrigin"] == "SIMULATED"

        changed = client.post(
            "/api/simulation/scenario",
            json={"scenario": "SENSOR_FAILURE"},
            headers={"X-API-Token": WRITE_TOKEN},
        )
        assert changed.status_code == 200
        assert changed.json()["scenario"] == "SENSOR_FAILURE"
        observed_types: list[str] = []
        failure_sample = None
        saw_failure_event = False
        for _ in range(32):
            event = websocket.receive_json()
            observed_types.append(event["type"])
            if event["type"] == "telemetry.sample" and event["data"].get("scenario") == "SENSOR_FAILURE":
                failure_sample = event
            if event["type"] == "sensor.failure_state":
                saw_failure_event = True
            if failure_sample is not None and saw_failure_event:
                break
        assert "simulation.scenario_changed" in observed_types
        assert saw_failure_event
        assert failure_sample is not None
        assert failure_sample["data"]["sensorHealth"]["flame_right"] == "failed"

        stopped = client.post("/api/simulation/stop", headers={"X-API-Token": WRITE_TOKEN})
        assert stopped.status_code == 200
        assert stopped.json()["running"] is False

    reset = client.post("/api/simulation/reset", headers={"X-API-Token": WRITE_TOKEN})
    assert reset.status_code == 200
    assert reset.json()["scenario"] == "NORMAL"
    assert client.get("/api/sensors/latest").json()["available"] is False
    assert client.get("/api/robot/safety").json()["physicalCommandsEnabled"] is False


def test_api_configuration_applies_sensor_override_failure_and_camera_disconnect(simulation_client: TestClient) -> None:
    client = simulation_client
    configured = client.post(
        "/api/simulation/config",
        json={
            "sensorOverrides": {"mq2": 444, "floatSwitchState": True},
            "sensorFailures": ["flame_right"],
            "cameraDisconnected": True,
        },
        headers={"X-API-Token": WRITE_TOKEN},
    )
    assert configured.status_code == 200
    started = client.post("/api/simulation/start", headers={"X-API-Token": WRITE_TOKEN})
    assert started.status_code == 200
    sample = client.get("/api/sensors/latest").json()["telemetry"]
    assert sample is not None
    assert sample["dataOrigin"] == "SIMULATED"
    assert sample["sensors"]["mq2"] == 444
    assert sample["sensors"]["floatSwitchState"] is True
    assert sample["sensors"]["flameRight"] is None
    assert sample["cameraState"] == "SIMULATED_DISCONNECTED"
    assert sample["sensorHealth"]["flame_right"] == "failed"
    stopped = client.post("/api/simulation/stop", headers={"X-API-Token": WRITE_TOKEN})
    assert stopped.status_code == 200


def test_frontend_simulation_websocket_is_origin_scoped_and_receives_ticks(simulation_client: TestClient) -> None:
    client = simulation_client
    with client.websocket_connect(
        "/ws/simulation", headers={"origin": "http://localhost:5173"}
    ) as websocket:
        ready = websocket.receive_json()
        assert ready["data"]["data_origin"] == "SIMULATED"
        client.post("/api/simulation/start", headers={"X-API-Token": WRITE_TOKEN})
        seen_types: set[str] = set()
        simulated_sample = None
        for _ in range(12):
            event = websocket.receive_json()
            seen_types.add(event["type"])
            if event["type"] == "telemetry.sample":
                simulated_sample = event["data"]
                break
        assert "simulation.started" in seen_types
        assert simulated_sample is not None
        assert simulated_sample["dataOrigin"] == "SIMULATED"
        client.post("/api/simulation/stop", headers={"X-API-Token": WRITE_TOKEN})

    with pytest.raises(WebSocketDisconnect) as denied:
        with client.websocket_connect(
            "/ws/simulation", headers={"origin": "https://unlisted.example"}
        ):
            pass
    assert denied.value.code == 1008


def test_simulation_controls_are_disabled_in_hardware_mode(tmp_path: Path) -> None:
    settings = Settings(
        environment="test",
        mode="hardware",
        write_token=SecretStr(WRITE_TOKEN),
        database_path=tmp_path / "hardware-mode.sqlite3",
        log_level="ERROR",
    )
    with TestClient(create_app(settings)) as client:
        status = client.get("/api/simulation/status").json()
        assert status["enabled"] is False
        assert status["dataOrigin"] is None
        response = client.post("/api/simulation/start", headers={"X-API-Token": WRITE_TOKEN})
        assert response.status_code == 409


def test_simulation_lifecycle_states_pause_resume_stop_reset(simulation_client: TestClient) -> None:
    client = simulation_client
    initial = client.get("/api/simulation/status").json()
    assert initial["state"] == "STOPPED"
    assert initial["running"] is False

    started = client.post("/api/simulation/start", headers={"X-API-Token": WRITE_TOKEN}).json()
    assert started["state"] == "RUNNING"
    assert started["running"] is True

    paused = client.post("/api/simulation/pause", headers={"X-API-Token": WRITE_TOKEN}).json()
    assert paused["state"] == "PAUSED"
    assert paused["running"] is False
    paused_tick = paused["tick"]

    resumed = client.post("/api/simulation/resume", headers={"X-API-Token": WRITE_TOKEN}).json()
    assert resumed["state"] == "RUNNING"
    assert resumed["running"] is True
    assert resumed["tick"] >= paused_tick

    stopped = client.post("/api/simulation/stop", headers={"X-API-Token": WRITE_TOKEN}).json()
    assert stopped["state"] == "STOPPED"
    assert stopped["running"] is False

    reset = client.post("/api/simulation/reset", headers={"X-API-Token": WRITE_TOKEN}).json()
    assert reset["state"] == "STOPPED"
    assert reset["tick"] == 0


def test_websocket_ping_pong_heartbeat_and_local_port_origin(simulation_client: TestClient) -> None:
    client = simulation_client
    with client.websocket_connect(
        "/ws/simulation", headers={"origin": "http://localhost:5175"}
    ) as websocket:
        ready = websocket.receive_json()
        assert ready["type"] == "connection.ready"
        websocket.send_json({"type": "ping", "ts": 12345})
        pong = websocket.receive_json()
        assert pong["type"] == "pong"
        assert pong["data"]["ts"] == 12345
