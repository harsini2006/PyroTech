from __future__ import annotations

import asyncio
import logging
import re
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import AsyncGenerator

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.routes import diagnostics, fire, incidents, mission, robot, sensors, simulation, system
from app.config import Settings, get_settings
from app.core.logging_config import RequestLogMiddleware, configure_logging
from app.services.container import build_services

logger = logging.getLogger("pyrotech.app")


def create_app(settings: Settings | None = None) -> FastAPI:
    app_settings = settings or get_settings()
    configure_logging(app_settings.log_level)
    started_at = datetime.now(timezone.utc)
    stop_monitor = asyncio.Event()

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncGenerator[None, None]:
        services = build_services(app_settings)
        application.state.services = services
        monitor_task = asyncio.create_task(
            services.devices.monitor(stop_monitor, app_settings.heartbeat_interval_seconds),
            name="device-heartbeat-monitor",
        )
        logger.info(
            "application_started",
            extra={"mode": app_settings.mode, "database": str(app_settings.database_path)},
        )
        if not app_settings.write_token.get_secret_value():
            logger.warning("write_endpoints_disabled_token_not_configured")
        try:
            yield
        finally:
            if app_settings.mode == "simulation":
                await services.simulation.stop()
            stop_monitor.set()
            monitor_task.cancel()
            try:
                await monitor_task
            except asyncio.CancelledError:
                pass
            logger.info("application_stopped")

    application = FastAPI(
        title=app_settings.app_name,
        version="0.1.0",
        description=(
            "PyroTECH backend. Simulation mode accepts only explicitly submitted sample data. "
            "Hardware adapters and physical actuator commands are not implemented."
        ),
        lifespan=lifespan,
    )
    application.state.settings = app_settings
    application.state.started_at = started_at
    application.state.ws_tickets = {}
    application.add_middleware(RequestLogMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Accept", "Content-Type", "X-API-Token"],
    )

    @application.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, error: RequestValidationError) -> JSONResponse:
        issues = [
            {"location": list(item.get("loc", ())), "message": item.get("msg", "Invalid value."), "type": item.get("type", "validation_error")}
            for item in error.errors()
        ]
        logger.info("request_validation_failed", extra={"path": request.url.path, "issue_count": len(issues)})
        return JSONResponse(status_code=422, content={"error": "validation_error", "issues": issues})

    @application.exception_handler(StarletteHTTPException)
    async def http_error_handler(request: Request, error: StarletteHTTPException) -> JSONResponse:
        message = error.detail if isinstance(error.detail, str) else "Request could not be completed."
        logger.info("http_error", extra={"path": request.url.path, "status_code": error.status_code})
        return JSONResponse(
            status_code=error.status_code,
            content={"error": "http_error", "message": message},
            headers=error.headers,
        )

    @application.exception_handler(Exception)
    async def unexpected_error_handler(request: Request, error: Exception) -> JSONResponse:
        logger.exception(
            "unhandled_request_error",
            extra={"path": request.url.path, "error_type": type(error).__name__},
        )
        return JSONResponse(
            status_code=500,
            content={"error": "internal_error", "message": "The request could not be completed."},
        )

    application.include_router(system.router, prefix="/api")
    application.include_router(sensors.router, prefix="/api")
    application.include_router(sensors.simulation_router, prefix="/api")
    application.include_router(simulation.router, prefix="/api")
    application.include_router(robot.router, prefix="/api")
    application.include_router(fire.router, prefix="/api")
    application.include_router(mission.router, prefix="/api")
    application.include_router(incidents.router, prefix="/api")
    application.include_router(diagnostics.router, prefix="/api")

    async def _serve_websocket(
        websocket: WebSocket,
        ready_data: dict[str, object],
        filter_fn=None,
        heartbeat_seconds: float = 15.0,
    ) -> None:
        await websocket.accept()
        services = websocket.app.state.services
        async with services.events.subscribe() as queue:
            await websocket.send_json({
                "type": "connection.ready",
                "emitted_at": datetime.now(timezone.utc).isoformat(),
                "data": ready_data,
            })

            async def _reader() -> None:
                while True:
                    payload = await websocket.receive_json()
                    if isinstance(payload, dict) and payload.get("type") == "ping":
                        await websocket.send_json({
                            "type": "pong",
                            "emitted_at": datetime.now(timezone.utc).isoformat(),
                            "data": {"ts": payload.get("ts")},
                        })

            reader_task = asyncio.create_task(_reader())
            try:
                while True:
                    get_task = asyncio.create_task(queue.get())
                    done, _ = await asyncio.wait(
                        {get_task, reader_task},
                        timeout=heartbeat_seconds,
                        return_when=asyncio.FIRST_COMPLETED,
                    )
                    if reader_task in done:
                        get_task.cancel()
                        exc = reader_task.exception()
                        if exc is not None:
                            raise exc
                        break
                    if get_task in done:
                        event = get_task.result()
                        if filter_fn is None or filter_fn(event):
                            await websocket.send_json(event)
                    else:
                        get_task.cancel()
                        await websocket.send_json({
                            "type": "ping",
                            "emitted_at": datetime.now(timezone.utc).isoformat(),
                            "data": {},
                        })
            except WebSocketDisconnect:
                logger.info("websocket_disconnected")
            finally:
                reader_task.cancel()
                try:
                    await reader_task
                except (asyncio.CancelledError, WebSocketDisconnect, Exception):
                    pass

    @application.websocket("/ws/events")
    async def websocket_events(websocket: WebSocket) -> None:
        ticket = websocket.query_params.get("ticket", "")
        expires_at = websocket.app.state.ws_tickets.pop(ticket, None)
        if not ticket or expires_at is None or expires_at <= time.monotonic():
            await websocket.close(code=1008, reason="A valid single-use WebSocket ticket is required.")
            return
        await _serve_websocket(
            websocket,
            ready_data={"mode": app_settings.mode, "physical_commands_enabled": False},
        )

    @application.websocket("/ws/simulation")
    async def websocket_simulation_events(websocket: WebSocket) -> None:
        origin = websocket.headers.get("origin")
        local_dev_origin = bool(
            origin
            and app_settings.environment in {"development", "test"}
            and re.fullmatch(r"https?://(localhost|127\.0\.0\.1)(:\d{1,5})?", origin)
        )
        if app_settings.mode != "simulation" or (origin not in app_settings.cors_origins and not local_dev_origin):
            await websocket.close(code=1008, reason="Simulation stream is only available to configured local origins in simulation mode.")
            return
        allowed_types = {
            "simulation.started", "simulation.stopped", "simulation.paused", "simulation.resumed",
            "simulation.reset", "simulation.scenario_changed", "simulation.configured", "simulation.tick",
            "simulation.error", "telemetry.sample", "telemetry.reset",
            "mission.transition", "sensor.failure_state", "camera.state", "device.state",
        }

        def _allow_sim_event(event: dict) -> bool:
            if event.get("type") not in allowed_types:
                return False
            data = event.get("data", {})
            if event.get("type") == "telemetry.sample" and data.get("dataOrigin") != "SIMULATED":
                return False
            return True

        await _serve_websocket(
            websocket,
            ready_data={"mode": "simulation", "data_origin": "SIMULATED", "physical_actuators_enabled": False},
            filter_fn=_allow_sim_event,
        )

    return application


app = create_app()
