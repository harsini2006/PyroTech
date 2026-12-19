from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from app.models.simulation import (
    CameraState,
    RobotPosition,
    ScenarioDescription,
    ScenarioName,
    SensorChannel,
    SimulationOverrides,
)
from app.models.telemetry import SensorReadings, VisualDetection

SENSOR_CHANNELS = tuple(channel.value for channel in SensorChannel)


@dataclass(frozen=True, slots=True)
class ScenarioSpec:
    description: str
    expected_inputs: tuple[str, ...]
    expected_outputs: tuple[str, ...]
    sensors: dict[str, float | bool]
    detections: tuple[tuple[str, float], ...] = ()
    sensor_failures: tuple[str, ...] = ()
    camera_disconnected: bool = False
    arduino_disconnected: bool = False
    mission_phase: str = "IDLE"
    transition_after_tick: int | None = None
    phase_after_transition: str | None = None
    movement_state: str = "SIMULATED_STATIONARY"
    position: tuple[float, float, float] = (0.0, 0.0, 0.0)
    velocity_per_tick: tuple[float, float, float] = (0.0, 0.0, 0.0)
    battery_drain_per_tick: float = 0.0
    tank_drain_per_tick: float = 0.0
    notes: tuple[str, ...] = ()


SCENARIOS: dict[ScenarioName, ScenarioSpec] = {
    ScenarioName.NORMAL: ScenarioSpec(
        description="Baseline environment; no fire decision is inferred.",
        expected_inputs=("all sensor channels report", "camera reports no detections", "Arduino simulation link available"),
        expected_outputs=("low example flame/gas readings", "SIMULATED origin", "mission phase IDLE"),
        sensors={"flame_left": 0.08, "flame_center": 0.07, "flame_right": 0.09, "mq2": 145.0, "dht_temperature": 24.0, "humidity": 42.0, "ds18b20": 24.3, "ultrasonic_distance_cm": 180.0, "water_tank_level_percent": 95.0, "float_switch_state": False, "battery_voltage": 12.6},
        movement_state="SIMULATED_PATROL",
        position=(0.0, 0.0, 0.0),
        velocity_per_tick=(0.15, 0.0, 0.0),
    ),
    ScenarioName.POSSIBLE_FIRE: ScenarioSpec(
        description="A deterministic possible-fire input set; no overall confidence or automatic decision is calculated.",
        expected_inputs=("centre flame 0.82", "MQ-2 raw value 520", "YOLO fire model output 0.68"),
        expected_outputs=("fire detection is SIMULATED", "mission enters review hold after two ticks", "no actuator command"),
        sensors={"flame_left": 0.12, "flame_center": 0.82, "flame_right": 0.39, "mq2": 520.0, "dht_temperature": 40.0, "humidity": 30.0, "ds18b20": 42.0, "ultrasonic_distance_cm": 90.0, "water_tank_level_percent": 95.0, "float_switch_state": False, "battery_voltage": 12.4},
        detections=(("fire", 0.68),),
        mission_phase="SIMULATED_SEARCHING",
        transition_after_tick=2,
        phase_after_transition="SIMULATED_HOLD_FOR_OPERATOR_REVIEW",
        movement_state="SIMULATED_APPROACH",
        position=(0.0, 0.0, 15.0),
        velocity_per_tick=(0.1, 0.04, 0.0),
        notes=("Scenario output only; not a verified fire or safety recommendation.",),
    ),
    ScenarioName.SMOKE_DETECTED: ScenarioSpec(
        description="Smoke/gas-channel example with no flame cue; values are scripted inputs, not calibrated gas concentration.",
        expected_inputs=("MQ-2 raw value 760", "flame channels remain low", "YOLO smoke model output 0.79"),
        expected_outputs=("smoke detection is SIMULATED", "mission phase SIMULATED_ASSESSING", "no automatic response"),
        sensors={"flame_left": 0.05, "flame_center": 0.06, "flame_right": 0.04, "mq2": 760.0, "dht_temperature": 29.0, "humidity": 37.0, "ds18b20": 30.0, "ultrasonic_distance_cm": 165.0, "water_tank_level_percent": 90.0, "float_switch_state": False, "battery_voltage": 12.2},
        detections=(("smoke", 0.79),),
        mission_phase="SIMULATED_ASSESSING",
        movement_state="SIMULATED_STATIONARY",
        notes=("MQ-2 is an uncalibrated simulated raw value; not ppm.",),
    ),
    ScenarioName.CONFLICTING_EVIDENCE: ScenarioSpec(
        description="A single high centre flame value conflicts with neighboring sensors and visual output.",
        expected_inputs=("centre flame 0.91", "left/right flame under 0.10", "MQ-2 155 and no visual fire detection"),
        expected_outputs=("sensor disagreement is visible", "mission phase SIMULATED_HOLD_FOR_OPERATOR_REVIEW", "no confidence score calculated"),
        sensors={"flame_left": 0.06, "flame_center": 0.91, "flame_right": 0.08, "mq2": 155.0, "dht_temperature": 24.5, "humidity": 41.0, "ds18b20": 25.0, "ultrasonic_distance_cm": 120.0, "water_tank_level_percent": 92.0, "float_switch_state": False, "battery_voltage": 12.3},
        mission_phase="SIMULATED_HOLD_FOR_OPERATOR_REVIEW",
        movement_state="SIMULATED_STATIONARY",
        notes=("Conflicting evidence is deliberately preserved, not averaged into a score.",),
    ),
    ScenarioName.SENSOR_FAILURE: ScenarioSpec(
        description="One directional flame channel stops reporting; other sample channels remain available.",
        expected_inputs=("right flame sensor heartbeat missing", "other configured channels report"),
        expected_outputs=("flame_right state FAILED", "no reliability percentage generated", "mission phase SIMULATED_SAFE_HOLD_SENSOR_FAULT"),
        sensors={"flame_left": 0.08, "flame_center": 0.07, "flame_right": 0.1, "mq2": 150.0, "dht_temperature": 24.0, "humidity": 42.0, "ds18b20": 24.3, "ultrasonic_distance_cm": 180.0, "water_tank_level_percent": 95.0, "float_switch_state": False, "battery_voltage": 12.5},
        sensor_failures=("flame_right",),
        mission_phase="SIMULATED_SAFE_HOLD_SENSOR_FAULT",
        movement_state="SIMULATED_STATIONARY",
    ),
    ScenarioName.CAMERA_FAILURE: ScenarioSpec(
        description="Camera feed is deliberately unavailable while sensor inputs remain scripted.",
        expected_inputs=("camera connection disabled", "sensor channels continue to report"),
        expected_outputs=("camera state SIMULATED_DISCONNECTED", "no YOLO detections emitted", "mission phase SIMULATED_SAFE_HOLD_CAMERA_FAULT"),
        sensors={"flame_left": 0.08, "flame_center": 0.07, "flame_right": 0.09, "mq2": 145.0, "dht_temperature": 24.0, "humidity": 42.0, "ds18b20": 24.3, "ultrasonic_distance_cm": 180.0, "water_tank_level_percent": 95.0, "float_switch_state": False, "battery_voltage": 12.4},
        camera_disconnected=True,
        mission_phase="SIMULATED_SAFE_HOLD_CAMERA_FAULT",
        movement_state="SIMULATED_STATIONARY",
    ),
    ScenarioName.LOW_BATTERY: ScenarioSpec(
        description="Battery voltage decreases by a fixed 0.05 V per generated tick; this is a scenario curve, not a battery model.",
        expected_inputs=("starting battery voltage 10.8 V", "fixed decrement 0.05 V/tick"),
        expected_outputs=("voltage changes reproducibly with tick index", "mission phase SIMULATED_RETURN_RECOMMENDED", "no movement command"),
        sensors={"flame_left": 0.08, "flame_center": 0.07, "flame_right": 0.09, "mq2": 145.0, "dht_temperature": 24.0, "humidity": 42.0, "ds18b20": 24.3, "ultrasonic_distance_cm": 180.0, "water_tank_level_percent": 95.0, "float_switch_state": False, "battery_voltage": 10.8},
        mission_phase="SIMULATED_RETURN_RECOMMENDED",
        movement_state="SIMULATED_STATIONARY",
        battery_drain_per_tick=0.05,
        notes=("No battery chemistry or real low-voltage cutoff is configured.",),
    ),
    ScenarioName.LOW_WATER: ScenarioSpec(
        description="Tank level follows a fixed 2.5 percentage-point-per-tick test curve; no pump is run.",
        expected_inputs=("starting tank level 24%", "fixed decrement 2.5 percentage-points/tick", "raw float switch state True"),
        expected_outputs=("tank level is SIMULATED and clamped at zero", "mission phase SIMULATED_REFILL_RECOMMENDED", "physical pump remains disabled"),
        sensors={"flame_left": 0.08, "flame_center": 0.07, "flame_right": 0.09, "mq2": 145.0, "dht_temperature": 24.0, "humidity": 42.0, "ds18b20": 24.3, "ultrasonic_distance_cm": 180.0, "water_tank_level_percent": 24.0, "float_switch_state": True, "battery_voltage": 12.1},
        mission_phase="SIMULATED_REFILL_RECOMMENDED",
        movement_state="SIMULATED_STATIONARY",
        tank_drain_per_tick=2.5,
        notes=("Float-switch polarity is wiring-specific; the boolean is raw and not interpreted.", "The tank trend does not represent pump activity."),
    ),
    ScenarioName.EMERGENCY_STOP: ScenarioSpec(
        description="A simulated emergency-stop state for UI/testing only; it does not send an actuator command.",
        expected_inputs=("scenario explicitly selected by operator/test"),
        expected_outputs=("movement state EMERGENCY_STOP_SIMULATED", "mission phase EMERGENCY_STOP_SIMULATED", "physical actuator outputs remain disabled"),
        sensors={"flame_left": 0.08, "flame_center": 0.07, "flame_right": 0.09, "mq2": 145.0, "dht_temperature": 24.0, "humidity": 42.0, "ds18b20": 24.3, "ultrasonic_distance_cm": 180.0, "water_tank_level_percent": 95.0, "float_switch_state": False, "battery_voltage": 12.3},
        mission_phase="EMERGENCY_STOP_SIMULATED",
        movement_state="EMERGENCY_STOP_SIMULATED",
        notes=("No stop request was sent to hardware; this scenario only drives simulated UI state.",),
    ),
    ScenarioName.POST_RESPONSE_VERIFICATION: ScenarioSpec(
        description="Scripted verification phase after a hypothetical response; it does not assert that physical suppression occurred.",
        expected_inputs=("low residual flame inputs", "temperatures approach scripted baseline", "no visual fire detection"),
        expected_outputs=("mission phase VERIFYING then VERIFIED_IN_SIMULATION after tick 2", "no physical action or verification is claimed"),
        sensors={"flame_left": 0.04, "flame_center": 0.04, "flame_right": 0.04, "mq2": 180.0, "dht_temperature": 28.0, "humidity": 45.0, "ds18b20": 29.0, "ultrasonic_distance_cm": 90.0, "water_tank_level_percent": 80.0, "float_switch_state": False, "battery_voltage": 12.0},
        mission_phase="SIMULATED_VERIFYING",
        transition_after_tick=2,
        phase_after_transition="VERIFIED_IN_SIMULATION",
        movement_state="SIMULATED_STATIONARY",
        notes=("This is a scripted scenario, not evidence that a real fire was extinguished.",),
    ),
}


class ScenarioManager:
    """Deterministic scenario definitions and tick-to-input mapping; no RNG is used."""

    def __init__(self, tick_interval_seconds: float) -> None:
        self.scenario = ScenarioName.NORMAL
        self.tick = 0
        self._default_interval = tick_interval_seconds
        self.overrides = SimulationOverrides()

    @property
    def definition(self) -> ScenarioSpec:
        return SCENARIOS[self.scenario]

    @property
    def tick_interval_seconds(self) -> float:
        return self.overrides.tick_interval_seconds or self._default_interval

    def select(self, scenario: ScenarioName) -> None:
        self.scenario = scenario
        self.tick = 0

    def configure(self, overrides: SimulationOverrides) -> None:
        self.overrides = overrides
        self.tick = 0

    def reset(self) -> None:
        self.scenario = ScenarioName.NORMAL
        self.tick = 0
        self.overrides = SimulationOverrides()

    def status(self, running: bool, mission_phase: str | None = None, state: str | None = None) -> dict[str, Any]:
        return {
            "running": running,
            "state": state or ("RUNNING" if running else "STOPPED"),
            "scenario": self.scenario,
            "tick": self.tick,
            "tick_interval_seconds": self.tick_interval_seconds,
            "data_origin": "SIMULATED",
            "mission_phase": mission_phase or self.mission_phase_for_tick(),
            "physical_actuators_enabled": False,
            "sensor_overrides": self.overrides.sensor_overrides,
            "sensor_failures": self.overrides.sensor_failures,
        }

    def mission_phase_for_tick(self) -> str:
        definition = self.definition
        if definition.transition_after_tick is not None and self.tick >= definition.transition_after_tick:
            return definition.phase_after_transition or definition.mission_phase
        return definition.mission_phase

    def catalogue(self) -> list[ScenarioDescription]:
        return [
            ScenarioDescription(
                scenario=name,
                description=spec.description,
                expected_inputs=list(spec.expected_inputs),
                expected_outputs=[*spec.expected_outputs, "Every generated telemetry sample is labeled SIMULATED."],
                transitions=(
                    f"Tick {spec.transition_after_tick}: {spec.mission_phase} -> {spec.phase_after_transition}"
                    if spec.transition_after_tick is not None
                    else "No automatic mission-phase transition; scenario changes only by explicit control."
                ),
            )
            for name, spec in SCENARIOS.items()
        ]

    def generate_frame(self, captured_at: datetime) -> dict[str, Any]:
        definition = self.definition
        override_values = self.overrides.sensor_overrides
        readings: dict[str, float | bool | None] = {key: value for key, value in definition.sensors.items()}
        readings.update(override_values)

        if "battery_voltage" not in override_values:
            battery = definition.sensors["battery_voltage"] - definition.battery_drain_per_tick * self.tick
            readings["battery_voltage"] = max(1.0, round(battery, 3))
        if "water_tank_level_percent" not in override_values:
            tank = definition.sensors["water_tank_level_percent"] - definition.tank_drain_per_tick * self.tick
            readings["water_tank_level_percent"] = max(0.0, round(tank, 2))

        failed = set(definition.sensor_failures)
        failed.update(str(channel) for channel in self.overrides.sensor_failures)
        arduino_disconnected = (
            self.overrides.arduino_disconnected
            if self.overrides.arduino_disconnected is not None
            else definition.arduino_disconnected
        )
        if arduino_disconnected:
            readings = {key: None for key in readings}

        sensor_health: dict[str, str] = {}
        sensor_heartbeats: dict[str, datetime | None] = {}
        for channel in SENSOR_CHANNELS:
            is_failed = arduino_disconnected or channel in failed
            sensor_health[channel] = "unavailable" if arduino_disconnected else "failed" if is_failed else "reporting"
            sensor_heartbeats[channel] = None if is_failed else captured_at
            if is_failed and not arduino_disconnected:
                readings[channel] = None

        camera_disconnected = (
            self.overrides.camera_disconnected
            if self.overrides.camera_disconnected is not None
            else definition.camera_disconnected
        )
        camera_state = CameraState.SIMULATED_DISCONNECTED if camera_disconnected else CameraState.SIMULATED_CONNECTED
        detections = [] if camera_disconnected else [
            VisualDetection(class_name=name, model_confidence=confidence, observed_at=captured_at)
            for name, confidence in definition.detections
        ]

        movement_tick = self.tick
        has_transitioned = (
            definition.transition_after_tick is not None
            and self.tick >= definition.transition_after_tick
        )
        if has_transitioned:
            movement_tick = definition.transition_after_tick or 0

        if self.overrides.robot_position is not None:
            position = self.overrides.robot_position
        else:
            x, y, heading = definition.position
            dx, dy, dheading = definition.velocity_per_tick
            position = RobotPosition(
                x_m=round(x + dx * movement_tick, 3),
                y_m=round(y + dy * movement_tick, 3),
                heading_degrees=round((heading + dheading * movement_tick) % 360, 2),
            )

        mission_phase = self.mission_phase_for_tick()
        component_states = {
            "arduino": "SIMULATED_DISCONNECTED" if arduino_disconnected else "SIMULATED_AVAILABLE",
            "raspberry_pi": "SIMULATED_AVAILABLE",
            "camera": "SIMULATED_DISCONNECTED" if camera_disconnected else "SIMULATED_CONNECTED",
            "motors": "SIMULATED_DISABLED",
            "pump": "SIMULATED_DISABLED",
        }
        notes = list(definition.notes)
        if arduino_disconnected:
            notes.append("All simulated Arduino sensor channels are unavailable for this tick.")

        frame = {
            "sensors": SensorReadings(**readings),
            "detections": detections,
            "sensor_health": sensor_health,
            "sensor_heartbeats": sensor_heartbeats,
            "camera_state": camera_state,
            "component_states": component_states,
            "robot_position": position,
            "movement_state": "SIMULATED_STATIONARY" if has_transitioned else definition.movement_state,
            "mission_phase": mission_phase,
            "notes": notes,
            "tick": self.tick,
        }
        self.tick += 1
        return frame
