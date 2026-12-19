# PyroTECH API Reference

FastAPI serves OpenAPI documentation at `/docs` when running on `http://127.0.0.1:8000`.

## System & Diagnostics
- `GET /api/system/health` — Backend and database health check.
- `GET /api/system/status` — Mode (`simulation` / `hardware`), database status, latest telemetry origin, and robot status.
- `POST /api/system/ws-ticket` *(X-API-Token)* — Issues a single-use, 30s WebSocket ticket for `/ws/events`.
- `GET /api/diagnostics` — Database, adapter, camera, and safety interlock diagnostics.

## Sensors, Fire & Robot
- `GET /api/sensors/latest` — Latest persisted telemetry sample and staleness flag.
- `GET /api/sensors/health` — Per-channel states (`reporting`, `failed`, `unavailable`) and sensor heartbeats.
- `POST /api/sensors/telemetry` *(X-API-Token, hardware mode only)* — Ingests hardware telemetry.
- `GET /api/fire/assessment` — Exposes current visual detections and sensor inputs without fabricated fusion scores.
- `GET /api/robot/status` & `GET /api/robot/safety` — Robot connectivity and safety lockout status.

## Simulation Engine (`simulation` mode)
- `GET /api/simulation/status` & `GET /api/simulation/scenarios`
- `POST /api/simulation/start`, `/stop`, `/reset`, `/scenario`, `/config` *(X-API-Token)*

## Missions & Incidents
- `GET /api/missions` & `POST /api/missions` *(X-API-Token)* — Draft mission records only.
- `GET /api/incidents` & `POST /api/incidents` *(X-API-Token)* — Operator-reported incidents.
