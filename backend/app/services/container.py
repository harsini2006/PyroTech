from __future__ import annotations

from dataclasses import dataclass

from app.config import Settings
from app.core.events import EventHub
from app.core.state_manager import StateManager
from app.core.storage import SQLiteStore
from app.services.camera_service import CameraService
from app.services.device_manager import DeviceManager
from app.services.fire_intelligence import FireIntelligenceService
from app.services.mission_service import MissionService
from app.services.sensor_service import SensorService
from app.services.simulation_service import SimulationService


@dataclass(slots=True)
class ServiceContainer:
    settings: Settings
    store: SQLiteStore
    events: EventHub
    state: StateManager
    devices: DeviceManager
    sensors: SensorService
    simulation: SimulationService
    fire: FireIntelligenceService
    missions: MissionService
    camera: CameraService


def build_services(settings: Settings) -> ServiceContainer:
    store = SQLiteStore(settings.database_path)
    events = EventHub()
    state = StateManager(store, events)
    devices = DeviceManager(settings, events)
    return ServiceContainer(
        settings=settings,
        store=store,
        events=events,
        state=state,
        devices=devices,
        sensors=SensorService(settings, state),
        simulation=SimulationService(settings, state),
        fire=FireIntelligenceService(state),
        missions=MissionService(state),
        camera=CameraService(settings),
    )
