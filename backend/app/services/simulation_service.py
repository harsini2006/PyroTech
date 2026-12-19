from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from app.config import Settings
from app.core.state_manager import StateManager
from app.models.simulation import (
    ScenarioChangeRequest,
    ScenarioName,
    SimulationConfigUpdate,
    SimulationLifecycleState,
    SimulationOverrides,
    SimulationStatus,
)
from app.models.telemetry import DataOrigin, TelemetryIn, TelemetryRecord
from app.services.scenario_manager import ScenarioManager

logger = logging.getLogger("pyrotech.simulation")


class SimulationService:
    """Deterministic, explicitly started simulator; it never uses random values."""

    def __init__(self, settings: Settings, state: StateManager) -> None:
        self.settings = settings
        self.state = state
        self.scenarios = ScenarioManager(settings.simulation_tick_seconds)
        self._running = False
        self._lifecycle = SimulationLifecycleState.STOPPED
        self._last_error: str | None = None
        self._stop_event: asyncio.Event | None = None
        self._task: asyncio.Task[None] | None = None
        self._control_lock = asyncio.Lock()
        self._tick_lock = asyncio.Lock()
        self._previous_phase: str | None = None
        self._previous_failed_channels: set[str] = set()
        self._previous_camera_state: str | None = None
        self._previous_arduino_state: str | None = None

    async def accept_sample(self, payload: TelemetryIn) -> TelemetryRecord:
        """Keep the explicit, single-sample injection endpoint for test clients."""
        if self.settings.mode != "simulation":
            raise RuntimeError("Simulation sample ingestion is disabled outside simulation mode.")
        record = TelemetryRecord(
            sample_id=self.state.new_record_id(),
            device_id=payload.device_id,
            captured_at=payload.captured_at,
            received_at=self.state.now(),
            sequence=payload.sequence,
            data_origin=DataOrigin.SIMULATED,
            sensors=payload.sensors,
            detections=payload.detections,
        )
        await self.state.record_telemetry(record)
        return record

    async def status(self) -> SimulationStatus:
        if self.settings.mode != "simulation":
            return SimulationStatus(
                enabled=False,
                running=False,
                state=SimulationLifecycleState.STOPPED,
                scenario=self.scenarios.scenario,
                tick=self.scenarios.tick,
                tick_interval_seconds=self.scenarios.tick_interval_seconds,
                data_origin=None,
                mission_phase="UNAVAILABLE",
                physical_actuators_enabled=False,
                note="Scenario simulation controls are disabled in hardware mode.",
            )
        return SimulationStatus(
            **self.scenarios.status(self._running, state=self._lifecycle.value),
            error=self._last_error,
        )

    def catalogue(self):
        return self.scenarios.catalogue()

    async def start(self, scenario: ScenarioName | None = None) -> SimulationStatus:
        self._require_simulation_mode()
        async with self._control_lock:
            self._last_error = None
            scenario_changed = False
            if scenario is not None and scenario != self.scenarios.scenario:
                async with self._tick_lock:
                    previous = self.scenarios.scenario
                    self.scenarios.select(scenario)
                    await self.state.clear_simulated_telemetry()
                    self._reset_transition_memory()
                    scenario_changed = True
                    await self.state.events.publish(
                        "simulation.scenario_changed",
                        {"previous": previous, "current": scenario, **self.scenarios.status(self._running, state=self._lifecycle.value)},
                    )
            if self._running:
                if scenario_changed:
                    async with self._tick_lock:
                        await self._publish_tick_locked()
                return await self.status()
            self._lifecycle = SimulationLifecycleState.STARTING
            self._stop_event = asyncio.Event()
            self._running = True
            self._lifecycle = SimulationLifecycleState.RUNNING
            await self.state.events.publish("simulation.started", self.scenarios.status(True, state=self._lifecycle.value))
            self._task = asyncio.create_task(self._run(), name="pyrotech-deterministic-simulator")
            return await self.status()

    async def pause(self) -> SimulationStatus:
        self._require_simulation_mode()
        async with self._control_lock:
            if not self._running:
                if self._lifecycle == SimulationLifecycleState.PAUSED:
                    return await self.status()
                raise RuntimeError("Simulation is not running and cannot be paused.")
            stop_event = self._stop_event
            task = self._task
            if stop_event is not None:
                stop_event.set()
        if task is not None:
            await task
        async with self._control_lock:
            self._running = False
            self._lifecycle = SimulationLifecycleState.PAUSED
            await self.state.events.publish("simulation.paused", self.scenarios.status(False, state=self._lifecycle.value))
            return await self.status()

    async def resume(self) -> SimulationStatus:
        self._require_simulation_mode()
        async with self._control_lock:
            if self._running:
                return await self.status()
            if self._lifecycle != SimulationLifecycleState.PAUSED:
                raise RuntimeError("Simulation is not paused; use start instead.")
            self._last_error = None
            self._lifecycle = SimulationLifecycleState.STARTING
            self._stop_event = asyncio.Event()
            self._running = True
            self._lifecycle = SimulationLifecycleState.RUNNING
            await self.state.events.publish("simulation.resumed", self.scenarios.status(True, state=self._lifecycle.value))
            self._task = asyncio.create_task(self._run(), name="pyrotech-deterministic-simulator")
            return await self.status()

    async def stop(self) -> SimulationStatus:
        self._require_simulation_mode()
        async with self._control_lock:
            if not self._running:
                self._lifecycle = SimulationLifecycleState.STOPPED
                return await self.status()
            self._lifecycle = SimulationLifecycleState.STOPPING
            stop_event = self._stop_event
            task = self._task
            if stop_event is not None:
                stop_event.set()
        if task is not None:
            await task
        async with self._control_lock:
            self._running = False
            self._lifecycle = SimulationLifecycleState.STOPPED
            await self.state.events.publish("simulation.stopped", self.scenarios.status(False, state=self._lifecycle.value))
            return await self.status()

    async def reset(self) -> SimulationStatus:
        self._require_simulation_mode()
        await self.stop()
        async with self._control_lock:
            async with self._tick_lock:
                self.scenarios.reset()
                await self.state.clear_simulated_telemetry()
                self._reset_transition_memory()
                self._last_error = None
                self._lifecycle = SimulationLifecycleState.STOPPED
                state = self.scenarios.status(False, state=self._lifecycle.value)
            await self.state.events.publish("simulation.reset", state)
            return SimulationStatus(**state)

    async def change_scenario(self, request: ScenarioChangeRequest) -> SimulationStatus:
        self._require_simulation_mode()
        async with self._control_lock:
            async with self._tick_lock:
                previous = self.scenarios.scenario
                self.scenarios.select(request.scenario)
                await self.state.clear_simulated_telemetry()
                self._reset_transition_memory()
                await self.state.events.publish(
                    "simulation.scenario_changed",
                    {"previous": previous, "current": request.scenario, **self.scenarios.status(self._running)},
                )
                if self._running:
                    await self._publish_tick_locked()
            return await self.status()

    async def configure(self, update: SimulationConfigUpdate) -> SimulationStatus:
        self._require_simulation_mode()
        async with self._control_lock:
            current = self.scenarios.overrides.model_dump(mode="python")
            changes = update.model_dump(mode="python", exclude_unset=True)
            for key, value in changes.items():
                if value is not None:
                    current[key] = value
            validated = SimulationOverrides.model_validate(current)
            async with self._tick_lock:
                self.scenarios.configure(validated)
                await self.state.clear_simulated_telemetry()
                self._reset_transition_memory()
                await self.state.events.publish("simulation.configured", self.scenarios.status(self._running))
                if self._running:
                    await self._publish_tick_locked()
            return await self.status()

    async def _run(self) -> None:
        stop_event = self._stop_event
        if stop_event is None:
            self._running = False
            return
        try:
            while not stop_event.is_set():
                async with self._tick_lock:
                    await self._publish_tick_locked()
                    interval = self.scenarios.tick_interval_seconds
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=interval)
                except TimeoutError:
                    continue
        except asyncio.CancelledError:
            raise
        except Exception as error:
            logger.exception("simulation_loop_failed", extra={"error_type": type(error).__name__})
            self._last_error = f"Simulation loop stopped after {type(error).__name__}."
            self._lifecycle = SimulationLifecycleState.ERROR
            await self.state.events.publish(
                "simulation.error", {"message": self._last_error}
            )
        finally:
            self._running = False

    async def _publish_tick_locked(self) -> TelemetryRecord:
        captured_at = datetime.now(timezone.utc)
        frame = self.scenarios.generate_frame(captured_at)
        record = TelemetryRecord(
            sample_id=self.state.new_record_id(),
            device_id=f"SIM-{self.settings.app_name.upper().replace(' ', '-')}",
            captured_at=captured_at,
            received_at=captured_at,
            sequence=frame["tick"],
            data_origin=DataOrigin.SIMULATED,
            sensors=frame["sensors"],
            detections=frame["detections"],
            scenario=self.scenarios.scenario,
            simulation_tick=frame["tick"],
            sensor_health=frame["sensor_health"],
            sensor_heartbeats=frame["sensor_heartbeats"],
            camera_state=frame["camera_state"],
            component_states=frame["component_states"],
            robot_position=frame["robot_position"],
            movement_state=frame["movement_state"],
            mission_phase=frame["mission_phase"],
            simulation_notes=frame["notes"],
        )
        await self.state.record_telemetry(record)
        await self.state.events.publish("simulation.tick", record.model_dump(mode="json", by_alias=True))

        phase = frame["mission_phase"]
        if phase != self._previous_phase:
            await self.state.events.publish(
                "mission.transition",
                {"from": self._previous_phase, "to": phase, "scenario": self.scenarios.scenario, "tick": frame["tick"], "data_origin": "SIMULATED"},
            )
            self._previous_phase = phase

        failures = {name for name, state in frame["sensor_health"].items() if state in {"failed", "unavailable"}}
        if failures != self._previous_failed_channels:
            await self.state.events.publish(
                "sensor.failure_state",
                {"failed_channels": sorted(failures), "scenario": self.scenarios.scenario, "data_origin": "SIMULATED"},
            )
            self._previous_failed_channels = failures

        camera_state = str(frame["camera_state"])
        if camera_state != self._previous_camera_state:
            await self.state.events.publish(
                "camera.state",
                {"state": camera_state, "scenario": self.scenarios.scenario, "data_origin": "SIMULATED"},
            )
            self._previous_camera_state = camera_state

        arduino_state = frame["component_states"]["arduino"]
        if arduino_state != self._previous_arduino_state:
            await self.state.events.publish(
                "device.state",
                {"component": "arduino", "state": arduino_state, "scenario": self.scenarios.scenario, "data_origin": "SIMULATED"},
            )
            self._previous_arduino_state = arduino_state
        return record

    def _reset_transition_memory(self) -> None:
        self._previous_phase = None
        self._previous_failed_channels.clear()
        self._previous_camera_state = None
        self._previous_arduino_state = None

    def _require_simulation_mode(self) -> None:
        if self.settings.mode != "simulation":
            raise RuntimeError("Scenario controls are available only in simulation mode.")
