# PyroTECH Communication Protocol

## REST & Authentication
- Payloads use JSON with camelCase field aliases (`ApiModel` in `backend/app/models/base.py`).
- Write endpoints require the `X-API-Token` header matching `PYROTECH_WRITE_TOKEN`.

## WebSocket Streams
- `ws://<host>/ws/simulation`: Origin-scoped stream available in `simulation` mode for `simulation.*`, `telemetry.sample`, `telemetry.reset`, `mission.transition`, `sensor.failure_state`, `camera.state`, and `device.state` events.
- `ws://<host>/ws/events?ticket=<token>`: Single-use ticket-authenticated stream for all system events in both `simulation` and `hardware` modes.
