# PyroTECH

Confidence-aware intelligent fire-response robot control suite, deterministic simulation engine, and FastAPI backend.

## Repository Structure

```text
PyroTECH/
├── frontend/   # React + TypeScript control dashboard (Vite)
├── backend/    # FastAPI backend, SQLite persistence, and simulation engine
├── arduino/    # Embedded sensor acquisition skeleton
└── docs/       # Architecture, API, hardware, and protocol documentation
```

## Quick Start

### Terminal 1 — Backend
```powershell
cd backend
.\.venv\Scripts\Activate.ps1
$env:PYROTECH_MODE = "simulation"
$env:PYROTECH_WRITE_TOKEN = "dev-test-token"
uvicorn app.main:app --reload
```

### Terminal 2 — React Frontend
```powershell
cd frontend
npm install
npm run dev
```

- React dashboard: `http://localhost:5173`
- FastAPI backend: `http://localhost:8000`
- API documentation: `http://localhost:8000/docs`
- WebSockets: `ws://localhost:8000/ws/simulation` and `ws://localhost:8000/ws/events`

## Tests
- Backend: `cd backend; .\.venv\Scripts\python.exe -m pytest -v`
- Frontend build: `cd frontend; npm run build`
- Frontend unit tests: `cd frontend; node --test --experimental-strip-types tests/frontend-api.test.ts`
