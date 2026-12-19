from __future__ import annotations

import math
from enum import StrEnum
from typing import Annotated

from pydantic import Field, field_validator

from app.models.base import ApiModel


class ScenarioName(StrEnum):
    NORMAL = "NORMAL"
    POSSIBLE_FIRE = "POSSIBLE_FIRE"
    SMOKE_DETECTED = "SMOKE_DETECTED"
    CONFLICTING_EVIDENCE = "CONFLICTING_EVIDENCE"
    SENSOR_FAILURE = "SENSOR_FAILURE"
    CAMERA_FAILURE = "CAMERA_FAILURE"
    LOW_BATTERY = "LOW_BATTERY"
    LOW_WATER = "LOW_WATER"
    EMERGENCY_STOP = "EMERGENCY_STOP"
    POST_RESPONSE_VERIFICATION = "POST_RESPONSE_VERIFICATION"


class SimulationLifecycleState(StrEnum):
    STOPPED = "STOPPED"
    STARTING = "STARTING"
    RUNNING = "RUNNING"
    PAUSED = "PAUSED"
    STOPPING = "STOPPING"
    ERROR = "ERROR"


class SensorChannel(StrEnum):
    FLAME_LEFT = "flame_left"
    FLAME_CENTER = "flame_center"
    FLAME_RIGHT = "flame_right"
    MQ2 = "mq2"
    DHT_TEMPERATURE = "dht_temperature"
    HUMIDITY = "humidity"
    DS18B20 = "ds18b20"
    ULTRASONIC_DISTANCE_CM = "ultrasonic_distance_cm"
    WATER_TANK_LEVEL_PERCENT = "water_tank_level_percent"
    FLOAT_SWITCH_STATE = "float_switch_state"
    BATTERY_VOLTAGE = "battery_voltage"


class CameraState(StrEnum):
    SIMULATED_CONNECTED = "SIMULATED_CONNECTED"
    SIMULATED_DISCONNECTED = "SIMULATED_DISCONNECTED"


class RobotPosition(ApiModel):
    x_m: Annotated[float, Field(allow_inf_nan=False)]
    y_m: Annotated[float, Field(allow_inf_nan=False)]
    heading_degrees: Annotated[float, Field(ge=0, lt=360, allow_inf_nan=False)]


class SimulationOverrides(ApiModel):
    sensor_overrides: dict[str, float | bool] = Field(default_factory=dict)
    sensor_failures: list[SensorChannel] = Field(default_factory=list)
    camera_disconnected: bool | None = None
    arduino_disconnected: bool | None = None
    robot_position: RobotPosition | None = None
    tick_interval_seconds: Annotated[float | None, Field(ge=0.25, le=60, allow_inf_nan=False)] = None

    @field_validator("sensor_overrides")
    @classmethod
    def validate_sensor_override_values(cls, values: dict[str, float | bool]) -> dict[str, float | bool]:
        aliases = {
            "flameLeft": "flame_left",
            "flameCenter": "flame_center",
            "flameRight": "flame_right",
            "dhtTemperature": "dht_temperature",
            "ultrasonicDistanceCm": "ultrasonic_distance_cm",
            "waterTankLevelPercent": "water_tank_level_percent",
            "floatSwitchState": "float_switch_state",
            "batteryVoltage": "battery_voltage",
        }
        normalized: dict[str, float | bool] = {}
        for original_key, value in values.items():
            key = aliases.get(original_key, original_key)
            if key not in {channel.value for channel in SensorChannel}:
                raise ValueError(f"Unsupported simulated sensor: {original_key}.")
            if key == SensorChannel.FLOAT_SWITCH_STATE.value:
                if not isinstance(value, bool):
                    raise ValueError("float_switch_state override must be boolean; polarity is wiring-specific.")
            else:
                if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
                    raise ValueError(f"{original_key} override must be a finite number.")
                value = float(value)
                if key in {SensorChannel.HUMIDITY.value, SensorChannel.WATER_TANK_LEVEL_PERCENT.value} and not 0 <= value <= 100:
                    raise ValueError(f"{original_key} override must be between 0 and 100.")
                if key == SensorChannel.ULTRASONIC_DISTANCE_CM.value and value < 0:
                    raise ValueError("ultrasonic distance cannot be negative.")
                if key == SensorChannel.BATTERY_VOLTAGE.value and value <= 0:
                    raise ValueError("battery voltage must be greater than zero.")
            normalized[key] = value
        return normalized

    @field_validator("sensor_failures")
    @classmethod
    def unique_failures(cls, values: list[SensorChannel]) -> list[SensorChannel]:
        return list(dict.fromkeys(values))


class ScenarioChangeRequest(ApiModel):
    scenario: ScenarioName


class SimulationStartRequest(ApiModel):
    scenario: ScenarioName | None = None


class SimulationConfigUpdate(ApiModel):
    sensor_overrides: dict[str, float | bool] | None = None
    sensor_failures: list[SensorChannel] | None = None
    camera_disconnected: bool | None = None
    arduino_disconnected: bool | None = None
    robot_position: RobotPosition | None = None
    tick_interval_seconds: Annotated[float | None, Field(ge=0.25, le=60, allow_inf_nan=False)] = None


class ScenarioDescription(ApiModel):
    scenario: ScenarioName
    description: str
    expected_inputs: list[str]
    expected_outputs: list[str]
    transitions: str


class SimulationStatus(ApiModel):
    enabled: bool = True
    running: bool
    state: SimulationLifecycleState = SimulationLifecycleState.STOPPED
    scenario: ScenarioName
    tick: int
    tick_interval_seconds: float
    data_origin: str | None = "SIMULATED"
    mission_phase: str
    physical_actuators_enabled: bool = False
    note: str = ""
    error: str | None = None
    sensor_overrides: dict[str, float | bool] = Field(default_factory=dict)
    sensor_failures: list[SensorChannel] = Field(default_factory=list)
