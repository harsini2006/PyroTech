# PyroTECH Architecture

PyroTECH is organized into four top-level domains:

- `frontend/`: React + TypeScript control centre (`Vite`) communicating with FastAPI over REST (`/api/*`) and WebSockets (`/ws/simulation`, `/ws/events`).
- `backend/`: FastAPI service (`app/main.py`) with SQLite persistence (`app/core/storage.py`), deterministic simulation engine (`app/services/simulation_service.py`, `app/services/scenario_manager.py`), and hardware adapter interfaces (`app/hardware/`).
- `arduino/`: Embedded sensor acquisition skeleton (`arduino/src/`).
- `docs/`: System, API, hardware, and protocol documentation.

## Operating Modes
- **Simulation Mode (`PYROTECH_MODE=simulation`)**: Runs the deterministic `ScenarioManager` with 10 reproducible scenarios (`NORMAL` through `POST_RESPONSE_VERIFICATION`). Physical actuators remain disabled (`physical_actuators_enabled=false`).
- **Hardware Mode (`PYROTECH_MODE=hardware`)**: Disables simulation controls (`409 Conflict`) and accepts authenticated device heartbeats and telemetry (`X-API-Token`). Physical actuator commands remain unimplemented/disabled by safety policy.
