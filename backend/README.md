# PyroTECH FastAPI backend

A separate Python API for the existing React/Vite application. It has simulation and hardware-reporting modes, REST endpoints, authenticated WebSocket event delivery, SQLite persistence, heartbeat staleness tracking, structured JSON logs, and API tests.

## Safety and data behavior

- Default mode is `simulation`. Starting the service or resetting the engine creates **no sensor samples** and does not fabricate robot, camera, or actuator connectivity.
- An operator/test must explicitly start the deterministic scenario engine. Only then does it emit constrained samples, all labeled `SIMULATED`; no random values or unrequested background stream are used.
- The one-shot `POST /api/simulation/telemetry` remains available for explicitly submitted test samples and always forces `dataOrigin: SIMULATED`.
- In `hardware` mode, the API can accept authenticated device-reported telemetry and heartbeats. A `connected` status means only that an authenticated heartbeat arrived within the configured timeout; it does not independently verify every physical component.
- The Arduino serial and Raspberry Pi/camera adapters are interface placeholders. They do not open ports, probe devices, load YOLO, or produce values.
- Mission creation saves a `draft`; it never starts navigation. There are no motor, pump, spray, or emergency-stop command endpoints. Physical controls are disabled and their safety status is explicit.
- Fire assessment exposes received sensor/model inputs but does not calculate fire confidence, infer an incident, or recommend an automatic action. No unverified fusion formula is present.

## Windows startup

Use Python 3.11 or newer. From PowerShell, run these steps:

1. `cd backend`
2. Create a virtual environment if needed: `py -3 -m venv .venv`
3. Install: `.\.venv\Scripts\python.exe -m pip install -r requirements.txt`
4. Run `Copy-Item .env.example .env`; replace `PYROTECH_WRITE_TOKEN` with a private random secret.
5. Run: `.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000`
6. Open `http://127.0.0.1:8000/docs` for the interactive OpenAPI documentation.
7. Run tests from this directory: `.\.venv\Scripts\python.exe -m pytest -q`.

If the venv already exists, skip step 2. Use `./.venv/Scripts/python.exe` from Git Bash instead of the PowerShell path.

The API defaults to loopback. Do not bind to a LAN address until deployment authentication, firewall rules, TLS termination, and device identity have been reviewed. The write token is shared-token protection for this initial backend, not a user/role identity system. WebSocket access uses a 30-second single-use ticket requested with the write token; do not put the long-lived token in the WebSocket URL.

## React integration status

The dashboard layout is unchanged. The frontend now listens to `/ws/simulation`, updates the existing demo ribbon, and shows received SIMULATED samples in its existing hardware-telemetry panel. Vite proxies `/ws/simulation` to `ws://127.0.0.1:8000`. The existing `/api` proxy still targets the legacy Node service at port `3001`; REST polling, incident history, and map REST calls are therefore not switched to FastAPI. Repointing the REST proxy and reconciling response contracts should be a separate integration step.

## REST API

All paths below are under `/api`:

| Method | Path | Purpose |
|---|---|---|
| GET | `/system/health` | Process/database health, not hardware health |
| GET | `/system/status` | Mode, latest sample availability, device status, controls state |
| POST | `/system/ws-ticket` | Issue one-use, short-lived WebSocket ticket; write token required |
| GET | `/sensors/latest` | Most recently received sample, or an explicit no-data response |
| GET | `/sensors/health` | Unknown/stale/sample-received status; no fabricated reliability score |
| POST | `/sensors/telemetry` | Authenticated hardware-reported sample; hardware mode only |
| POST | `/simulation/telemetry` | Explicitly submitted sample labeled `SIMULATED`; simulation mode only |
| GET | `/robot/status` | Reported heartbeat and connection state |
| GET | `/robot/safety` | Physical command/interlock availability (disabled) |
| POST | `/robot/heartbeat` | Authenticated device heartbeat; hardware mode only |
| GET | `/fire/assessment` | Evidence inputs and explicit not-evaluated status |
| GET, POST | `/missions` | List missions; create a draft only |
| GET | `/missions/{mission_id}` | Retrieve a saved draft |
| GET, POST | `/incidents` | List or record an operator/device-reported incident |
| GET | `/diagnostics` | Database, adapter, camera, and safety diagnostic summary |
| GET | `/simulation/status` | Engine state, selected scenario, tick and override summary |
| GET | `/simulation/scenarios` | Scenario catalogue with defined inputs, outputs, and transitions |
| POST | `/simulation/start` | Start deterministic sample generation; optional scenario in body |
| POST | `/simulation/stop` | Stop the tick loop |
| POST | `/simulation/reset` | Stop, restore NORMAL defaults, and clear simulated samples |
| POST | `/simulation/scenario` | Select a scenario; body: `{"scenario":"POSSIBLE_FIRE"}` |
| POST | `/simulation/config` | Configure sensor overrides/failures, camera/Arduino disconnection, robot position, tick interval |

Write routes require `X-API-Token`. Missing token configuration disables writes with `503`; a wrong or absent request token returns `401`. Input validation errors return `422`. The CORS allow-list is configured with `PYROTECH_CORS_ORIGINS`.

### Simulation scenarios and controls

No scenario runs until `POST /api/simulation/start` is called. Start, stop, reset, change-scenario, and configure routes require `X-API-Token`. The engine uses fixed baselines and fixed per-tick increments; the only non-reproducible fields are UTC capture/receive timestamps and unique record IDs.

| Scenario | Defined example inputs | Defined output behavior |
|---|---|---|
| `NORMAL` | Low illustrative flame/MQ-2 values; all channels reporting | `IDLE`; scripted patrol position advances 0.15 m per tick |
| `POSSIBLE_FIRE` | Centre flame 0.82; MQ-2 raw 520; simulated YOLO fire 0.68 | `SIMULATED_SEARCHING`, then operator-review hold at tick 2; no automatic decision |
| `SMOKE_DETECTED` | MQ-2 raw 760; simulated smoke detection 0.79; flame values low | `SIMULATED_ASSESSING`; MQ-2 is explicitly not ppm/calibrated concentration |
| `CONFLICTING_EVIDENCE` | Centre flame 0.91; adjacent flame values low; MQ-2 155; no visual fire detection | `SIMULATED_HOLD_FOR_OPERATOR_REVIEW`; values are not averaged into a confidence score |
| `SENSOR_FAILURE` | Right flame channel unavailable | Missing heartbeat and `failed` state for that channel; other channels continue |
| `CAMERA_FAILURE` | Camera unavailable; sensor channels remain present | No detection outputs; simulated camera-disconnected state |
| `LOW_BATTERY` | Starting voltage 10.8 V; fixed −0.05 V per tick, bounded at 1 V | `SIMULATED_RETURN_RECOMMENDED`; no movement/return command is sent |
| `LOW_WATER` | Starting tank 24%; fixed −2.5 percentage points per tick; raw float-switch state `true` | `SIMULATED_REFILL_RECOMMENDED`; pump remains disabled. Float-switch polarity is not interpreted |
| `EMERGENCY_STOP` | Explicitly selected scenario | `EMERGENCY_STOP_SIMULATED`; no hardware stop request or actuator command |
| `POST_RESPONSE_VERIFICATION` | Scripted low residual readings; no fire detection | `SIMULATED_VERIFYING`, then `VERIFIED_IN_SIMULATION` at tick 2; does not claim a real suppression outcome |

`POST /api/simulation/config` accepts optional `sensorOverrides`, `sensorFailures`, `cameraDisconnected`, `arduinoDisconnected`, `robotPosition`, and `tickIntervalSeconds`. Sensor override names accept camelCase or snake_case. For example, `{ "sensorOverrides": { "flameCenter": 0.33, "floatSwitchState": true }, "sensorFailures": ["flame_right"] }`. Values are validated; humidity and tank percentage are bounded 0–100, distance must be non-negative, and voltage must be positive. Sending an empty `sensorOverrides` object or empty `sensorFailures` list clears that respective override; use reset to restore all defaults.

Simulation ticks broadcast `telemetry.sample` and `simulation.tick`; state changes also emit `simulation.started`, `simulation.stopped`, `simulation.reset`, `simulation.scenario_changed`, `simulation.configured`, `mission.transition`, `sensor.failure_state`, `camera.state`, and `device.state`. All simulated samples carry explicit `SIMULATED` provenance. The simulator never calls hardware adapters or physical actuators.

The React dashboard subscribes to `/ws/simulation`, which is simulation-only, read-only, and accepts only browser `Origin` values listed in `PYROTECH_CORS_ORIGINS`. It broadcasts simulated events without requiring the long-lived write token in the browser. `/ws/events` remains token-ticket protected for the full backend event stream. Both WebSocket streams are in-process and intended for one API worker at this stage.

### Telemetry payload

Pydantic accepts camelCase or snake_case field names. Example shape for an explicitly submitted simulation sample:

- `deviceId`: device or test source identifier
- `capturedAt`: optional timestamp; defaults to server time
- `sequence`: optional source sequence number
- `sensors`: one or more fields: `flameLeft`, `flameCenter`, `flameRight`, `mq2`, `dhtTemperature`, `humidity`, `ds18b20`, `ultrasonicDistanceCm`, `waterTankLevelPercent`, `floatSwitchState`, `batteryVoltage`
- `detections`: optional list of `{ className, modelConfidence, observedAt }`

The service validates finiteness and humidity bounds but does not assign undocumented units, calibration thresholds, or sensor reliability. The write token must be sent in the header; the long-lived token is never part of a telemetry payload.

### WebSocket events

Connect to `/ws/events?ticket=<single-use-ticket>` after requesting `/api/system/ws-ticket` with `X-API-Token`. Tickets expire after 30 seconds and are consumed on connection. The server sends `connection.ready`, then broadcasts received telemetry, deterministic simulation ticks and transitions, incidents, draft missions, and heartbeat/connection changes. This is in-process fan-out for one backend process; use a shared broker before deploying multiple workers.

## Persistence and limitations

SQLite is created at `backend/data/pyrotech-fastapi.sqlite3` by default. Telemetry samples are retained up to 10,000 rows; incidents and mission drafts currently have no automatic retention policy. The process uses SQLite `user_version=1`; there is no production migration framework yet. Hardware adapters, camera/YOLO transport, calibrated fire logic, user accounts/RBAC, and all actuator commands remain unimplemented. This is a safe integration baseline, not a certified fire detection or robot control system.
