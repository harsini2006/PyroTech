import { useRobotStatus } from '../hooks/useRobotStatus';

function stateDotClass(state: string): string {
  const normalized = state.toLowerCase();
  if (normalized.includes('connected') || normalized.includes('available') || normalized === 'ready') {
    return 'green-dot';
  }
  if (normalized.includes('disconnected') || normalized.includes('error') || normalized.includes('unavailable')) {
    return 'red-dot';
  }
  return 'amber-dot';
}

function shortStateLabel(state: string): string {
  return state.replace(/^SIMULATED_/, 'SIM ').replaceAll('_', ' ').toLowerCase();
}

export function ConnectionStatus() {
  const { apiOnline, wsState, raspberryPiState, arduinoState } = useRobotStatus();

  const wsLabel =
    wsState === 'connected'
      ? 'WS LIVE'
      : wsState === 'reconnecting'
        ? 'WS RECONNECTING'
        : wsState === 'connecting'
          ? 'WS CONNECTING'
          : 'WS OFFLINE';

  const wsDot =
    wsState === 'connected' ? 'green-dot' : wsState === 'disconnected' ? 'red-dot' : 'amber-dot';

  return (
    <>
      <div className={`system-status ${apiOnline ? 'api-online' : 'api-offline'}`}>
        <span className={`status-dot ${apiOnline ? 'green-dot' : 'red-dot'}`} />
        <span>API {apiOnline ? 'ONLINE' : 'OFFLINE'}</span>
      </div>
      <div className="top-divider" />
      <div className="connection-pills">
        <span className="connection-pill" title="WebSocket stream status">
          <span className={`tiny-dot ${wsDot}`} /> {wsLabel}
        </span>
        <span className="connection-pill" title={`Raspberry Pi: ${raspberryPiState}`}>
          <span className={`tiny-dot ${stateDotClass(raspberryPiState)}`} /> Pi · {shortStateLabel(raspberryPiState)}
        </span>
        <span className="connection-pill" title={`Arduino: ${arduinoState}`}>
          <span className={`tiny-dot ${stateDotClass(arduinoState)}`} /> UNO · {shortStateLabel(arduinoState)}
        </span>
      </div>
    </>
  );
}
