import { useMemo } from 'react';
import { useSystem } from '../context/SystemContext';

export function useRobotStatus() {
  const {
    apiOnline,
    apiError,
    wsState,
    wsDetail,
    systemStatus,
    robotStatus,
    robotSafety,
    latestTelemetry,
    diagnostics,
    refreshDiagnostics,
  } = useSystem();

  const mode = systemStatus?.mode ?? (robotStatus?.mode as 'simulation' | 'hardware' | undefined) ?? 'simulation';

  const componentStates = useMemo(() => {
    if (latestTelemetry?.componentStates && Object.keys(latestTelemetry.componentStates).length > 0) {
      return latestTelemetry.componentStates;
    }
    return robotStatus?.reportedComponents ?? {};
  }, [latestTelemetry, robotStatus]);

  const raspberryPiState =
    componentStates.raspberry_pi ??
    (mode === 'simulation' ? 'SIMULATED_AVAILABLE' : robotStatus?.connectionState ?? 'unknown');

  const arduinoState =
    componentStates.arduino ??
    (mode === 'simulation' ? 'SIMULATED_AVAILABLE' : robotStatus?.connectionState ?? 'unknown');

  const cameraState =
    latestTelemetry?.cameraState ??
    componentStates.camera ??
    (mode === 'simulation' ? 'SIMULATED_CONNECTED' : 'unknown');

  return {
    apiOnline,
    apiError,
    wsState,
    wsDetail,
    mode,
    robotStatus,
    robotSafety,
    componentStates,
    raspberryPiState,
    arduinoState,
    cameraState,
    position: latestTelemetry?.robotPosition ?? null,
    movementState: latestTelemetry?.movementState ?? null,
    diagnostics,
    refreshDiagnostics,
  };
}
