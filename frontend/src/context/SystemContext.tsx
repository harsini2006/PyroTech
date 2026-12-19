import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  pyrotechApi,
  type DiagnosticsResponse,
  type FireAssessmentResponse,
  type IncidentRecord,
  type MissionRecord,
  type RobotSafetyStatus,
  type RobotStatus,
  type ScenarioDescription,
  type ScenarioName,
  type SensorHealthResponse,
  type SimulationStatus,
  type SystemStatusResponse,
  type TelemetryRecord,
} from '../services/api';
import { createEventStream, type BackendEvent, type WsConnectionState } from '../services/websocket';

export interface ActivityEntry {
  id: string;
  time: string;
  title: string;
  detail: string;
  tone: 'amber' | 'blue' | 'green' | 'red' | 'muted';
}

export interface ToastMessage {
  text: string;
  tone: 'info' | 'success' | 'error';
}

export interface OperatorPreferences {
  audibleAlerts: boolean;
  fireNotifications: boolean;
  detectionOverlay: boolean;
  showSimulationBanner: boolean;
}

const DEFAULT_PREFS: OperatorPreferences = {
  audibleAlerts: true,
  fireNotifications: true,
  detectionOverlay: true,
  showSimulationBanner: true,
};

const STALE_AFTER_MS = 15_000;

interface SystemContextValue {
  loading: boolean;
  apiOnline: boolean;
  apiError: string | null;
  wsState: WsConnectionState;
  wsDetail: string | null;
  systemStatus: SystemStatusResponse | null;
  latestTelemetry: TelemetryRecord | null;
  telemetryHistory: TelemetryRecord[];
  telemetryMessage: string;
  isTelemetryStale: boolean;
  sensorHealth: SensorHealthResponse | null;
  robotStatus: RobotStatus | null;
  robotSafety: RobotSafetyStatus | null;
  fireAssessment: FireAssessmentResponse | null;
  missions: MissionRecord[];
  missionExecutionEnabled: boolean;
  incidents: IncidentRecord[];
  diagnostics: DiagnosticsResponse | null;
  simulationStatus: SimulationStatus | null;
  scenarios: ScenarioDescription[];
  activity: ActivityEntry[];
  writeToken: string;
  setWriteToken: (token: string) => void;
  preferences: OperatorPreferences;
  updatePreferences: (next: Partial<OperatorPreferences>) => void;
  toast: ToastMessage | null;
  notify: (text: string, tone?: 'info' | 'success' | 'error') => void;
  clearToast: () => void;
  refreshAll: () => Promise<void>;
  refreshDiagnostics: () => Promise<void>;
  refreshIncidents: () => Promise<void>;
  refreshMissions: () => Promise<void>;
  runAction: <T>(label: string, fn: () => Promise<T>) => Promise<T | null>;
}

const SystemContext = createContext<SystemContextValue | null>(null);

export function SystemProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [apiOnline, setApiOnline] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [wsState, setWsState] = useState<WsConnectionState>('connecting');
  const [wsDetail, setWsDetail] = useState<string | null>(null);

  const [systemStatus, setSystemStatus] = useState<SystemStatusResponse | null>(null);
  const [latestTelemetry, setLatestTelemetry] = useState<TelemetryRecord | null>(null);
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetryRecord[]>([]);
  const [telemetryMessage, setTelemetryMessage] = useState('Waiting for telemetry...');
  const [sensorHealth, setSensorHealth] = useState<SensorHealthResponse | null>(null);
  const [robotStatus, setRobotStatus] = useState<RobotStatus | null>(null);
  const [robotSafety, setRobotSafety] = useState<RobotSafetyStatus | null>(null);
  const [fireAssessment, setFireAssessment] = useState<FireAssessmentResponse | null>(null);
  const [missions, setMissions] = useState<MissionRecord[]>([]);
  const [missionExecutionEnabled, setMissionExecutionEnabled] = useState(false);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsResponse | null>(null);
  const [simulationStatus, setSimulationStatus] = useState<SimulationStatus | null>(null);
  const [scenarios, setScenarios] = useState<ScenarioDescription[]>([]);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [writeToken, setWriteTokenState] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem('pyrotech_write_token') ?? '';
    } catch {
      return '';
    }
  });

  const [preferences, setPreferences] = useState<OperatorPreferences>(() => {
    try {
      const raw = window.sessionStorage.getItem('pyrotech_preferences');
      return raw ? { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<OperatorPreferences>) } : DEFAULT_PREFS;
    } catch {
      return DEFAULT_PREFS;
    }
  });

  const setWriteToken = useCallback((token: string) => {
    setWriteTokenState(token);
    try {
      if (token) window.sessionStorage.setItem('pyrotech_write_token', token);
      else window.sessionStorage.removeItem('pyrotech_write_token');
    } catch {
      // ignore storage errors
    }
  }, []);

  const updatePreferences = useCallback((next: Partial<OperatorPreferences>) => {
    setPreferences((prev) => {
      const updated = { ...prev, ...next };
      try {
        window.sessionStorage.setItem('pyrotech_preferences', JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }
      return updated;
    });
  }, []);

  const notify = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({ text, tone });
  }, []);

  const clearToast = useCallback(() => setToast(null), []);

  const pushActivity = useCallback((title: string, detail: string, tone: ActivityEntry['tone'] = 'blue') => {
    const time = new Date().toLocaleTimeString('en-GB', { hour12: false });
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setActivity((prev) => [{ id, time, title, detail, tone }, ...prev].slice(0, 12));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const refreshDiagnostics = useCallback(async () => {
    const diag = await pyrotechApi.getDiagnostics();
    setDiagnostics(diag);
  }, []);

  const refreshIncidents = useCallback(async () => {
    const res = await pyrotechApi.listIncidents();
    setIncidents(res.incidents);
  }, []);

  const refreshMissions = useCallback(async () => {
    const res = await pyrotechApi.listMissions();
    setMissions(res.missions);
    setMissionExecutionEnabled(res.executionEnabled);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [
        healthRes,
        statusRes,
        latestRes,
        sensorHealthRes,
        robotRes,
        safetyRes,
        fireRes,
        missionRes,
        incidentRes,
        diagRes,
        simStatusRes,
        scenarioRes,
      ] = await Promise.all([
        pyrotechApi.getHealth(),
        pyrotechApi.getSystemStatus(),
        pyrotechApi.getLatestTelemetry(),
        pyrotechApi.getSensorHealth(),
        pyrotechApi.getRobotStatus(),
        pyrotechApi.getRobotSafety(),
        pyrotechApi.getFireAssessment(),
        pyrotechApi.listMissions(),
        pyrotechApi.listIncidents(),
        pyrotechApi.getDiagnostics(),
        pyrotechApi.getSimulationStatus(),
        pyrotechApi.listScenarios(),
      ]);

      setApiOnline(healthRes.ok);
      setApiError(null);
      setSystemStatus(statusRes);
      setLatestTelemetry(latestRes.telemetry);
      setTelemetryMessage(latestRes.message);
      if (latestRes.telemetry) {
        const latest = latestRes.telemetry;
        setTelemetryHistory((prev) => {
          if (prev.some((item) => item.sampleId === latest.sampleId)) return prev;
          return [...prev, latest].slice(-20);
        });
      }
      setSensorHealth(sensorHealthRes);
      setRobotStatus(robotRes);
      setRobotSafety(safetyRes);
      setFireAssessment(fireRes);
      setMissions(missionRes.missions);
      setMissionExecutionEnabled(missionRes.executionEnabled);
      setIncidents(incidentRes.incidents);
      setDiagnostics(diagRes);
      setSimulationStatus(simStatusRes);
      setScenarios(scenarioRes.scenarios);
    } catch (error) {
      setApiOnline(false);
      setApiError(error instanceof Error ? error.message : 'Unable to reach PyroTECH FastAPI backend.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial REST load + periodic health/fallback sync
  useEffect(() => {
    void refreshAll();
    const timer = window.setInterval(() => {
      void pyrotechApi
        .getHealth()
        .then((h) => {
          setApiOnline(h.ok);
          if (h.ok) setApiError(null);
        })
        .catch(() => {
          setApiOnline(false);
          setApiError('FastAPI backend unreachable.');
        });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [refreshAll]);

  const handleEventRef = useRef<(event: BackendEvent) => void>(() => {});
  handleEventRef.current = (event: BackendEvent) => {
    const data = event.data ?? {};
    if (event.type === 'telemetry.sample' || event.type === 'simulation.tick') {
      const record = data as unknown as TelemetryRecord;
      if (record.sampleId) {
        setLatestTelemetry(record);
        setTelemetryMessage(
          record.dataOrigin === 'SIMULATED'
            ? `Simulated sample · ${record.scenario ?? 'NORMAL'} (tick ${record.simulationTick ?? 0})`
            : 'Hardware telemetry received.',
        );
        setTelemetryHistory((prev) => {
          if (prev.some((item) => item.sampleId === record.sampleId)) return prev;
          return [...prev, record].slice(-20);
        });
        if (record.sensorHealth) {
          setSensorHealth((prev) => ({
            status: 'sample_received',
            dataOrigin: record.dataOrigin,
            deviceId: record.deviceId,
            lastSampleAt: record.receivedAt,
            stale: false,
            channelsReceived: Object.entries(record.sensors)
              .filter(([, value]) => value !== null && value !== undefined)
              .map(([key]) => key),
            channelStates: record.sensorHealth ?? prev?.channelStates ?? {},
            sensorHeartbeats: record.sensorHeartbeats ?? prev?.sensorHeartbeats ?? {},
            note: prev?.note ?? 'Live telemetry channel states updated.',
          }));
        }
        setSimulationStatus((prev) =>
          prev && record.dataOrigin === 'SIMULATED'
            ? {
                ...prev,
                running: true,
                state: 'RUNNING',
                scenario: (record.scenario as ScenarioName) ?? prev.scenario,
                tick: record.simulationTick ?? prev.tick,
                missionPhase: record.missionPhase ?? prev.missionPhase,
              }
            : prev,
        );
        // Refresh fire assessment lazily on telemetry updates
        void pyrotechApi.getFireAssessment().then(setFireAssessment).catch(() => undefined);
      }
      return;
    }

    if (event.type === 'telemetry.reset' || event.type === 'simulation.reset') {
      setLatestTelemetry(null);
      setTelemetryHistory([]);
      setTelemetryMessage('Simulation reset. No active telemetry.');
      if (event.type === 'simulation.reset') {
        setSimulationStatus((prev) =>
          prev
            ? {
                ...prev,
                running: false,
                state: 'STOPPED',
                scenario: 'NORMAL',
                tick: 0,
                missionPhase: 'IDLE',
                error: null,
                sensorOverrides: {},
                sensorFailures: [],
              }
            : prev,
        );
        pushActivity('Simulation reset', 'Returned to NORMAL scenario (tick 0).', 'muted');
      }
      return;
    }

    if (event.type === 'simulation.started') {
      setSimulationStatus((prev) =>
        prev ? { ...prev, running: true, state: 'RUNNING', error: null, scenario: (data.scenario as ScenarioName) ?? prev.scenario } : prev,
      );
      pushActivity('Simulation started', `Scenario: ${String(data.scenario ?? 'NORMAL')}`, 'green');
      return;
    }

    if (event.type === 'simulation.paused') {
      setSimulationStatus((prev) => (prev ? { ...prev, running: false, state: 'PAUSED' } : prev));
      pushActivity('Simulation paused', `Paused at tick ${String(data.tick ?? 0)}`, 'amber');
      return;
    }

    if (event.type === 'simulation.resumed') {
      setSimulationStatus((prev) => (prev ? { ...prev, running: true, state: 'RUNNING' } : prev));
      pushActivity('Simulation resumed', `Resumed from tick ${String(data.tick ?? 0)}`, 'green');
      return;
    }

    if (event.type === 'simulation.stopped') {
      setSimulationStatus((prev) => (prev ? { ...prev, running: false, state: 'STOPPED' } : prev));
      pushActivity('Simulation stopped', 'Deterministic tick loop stopped.', 'muted');
      return;
    }

    if (event.type === 'simulation.error') {
      const msg = String(data.message ?? 'Simulation error');
      setSimulationStatus((prev) => (prev ? { ...prev, running: false, state: 'ERROR', error: msg } : prev));
      pushActivity('Simulation error', msg, 'red');
      return;
    }

    if (event.type === 'simulation.scenario_changed') {
      const nextScenario = String(data.current ?? data.scenario ?? 'NORMAL') as ScenarioName;
      setSimulationStatus((prev) =>
        prev ? { ...prev, scenario: nextScenario, tick: 0, missionPhase: String(data.mission_phase ?? prev.missionPhase) } : prev,
      );
      pushActivity('Scenario changed', `Active scenario set to ${nextScenario}`, 'blue');
      return;
    }

    if (event.type === 'simulation.configured') {
      pushActivity('Simulation configured', 'Sensor overrides or fault flags updated.', 'amber');
      void pyrotechApi.getSimulationStatus().then(setSimulationStatus).catch(() => undefined);
      return;
    }

    if (event.type === 'mission.transition') {
      pushActivity(
        'Mission phase transition',
        `${String(data.from ?? 'INIT')} → ${String(data.to ?? 'UNKNOWN')}`,
        'amber',
      );
      return;
    }

    if (event.type === 'sensor.failure_state') {
      const failed = Array.isArray(data.failed_channels) ? data.failed_channels.join(', ') : 'none';
      pushActivity(
        'Sensor health change',
        failed ? `Faulted channels: ${failed}` : 'All sensor channels reporting.',
        failed ? 'red' : 'green',
      );
      return;
    }

    if (event.type === 'camera.state') {
      pushActivity('Camera state updated', `State: ${String(data.state ?? 'UNKNOWN')}`, 'amber');
      return;
    }

    if (event.type === 'device.state') {
      pushActivity(
        'Device state updated',
        `${String(data.component ?? 'device')}: ${String(data.state ?? 'UNKNOWN')}`,
        'amber',
      );
      return;
    }

    if (event.type === 'incident.recorded') {
      const record = data as unknown as IncidentRecord;
      if (record.incidentId) {
        setIncidents((prev) => [record, ...prev.filter((i) => i.incidentId !== record.incidentId)]);
        pushActivity('Incident recorded', `${record.title} (${record.category})`, 'amber');
      }
      return;
    }

    if (event.type === 'mission.drafted') {
      const record = data as unknown as MissionRecord;
      if (record.missionId) {
        setMissions((prev) => [record, ...prev.filter((m) => m.missionId !== record.missionId)]);
        pushActivity('Mission draft created', record.name, 'blue');
      }
      return;
    }

    if (event.type === 'robot.connection' || event.type === 'robot.heartbeat') {
      setRobotStatus(data as unknown as RobotStatus);
    }
  };

  // Subscribe to WebSocket stream
  const mode = systemStatus?.mode ?? 'simulation';
  useEffect(() => {
    const disconnect = createEventStream({
      mode,
      writeToken: writeToken || undefined,
      onEvent: (event) => handleEventRef.current(event),
      onStateChange: (state, detail) => {
        setWsState(state);
        setWsDetail(detail ?? null);
      },
    });
    return disconnect;
  }, [mode, writeToken]);

  const isTelemetryStale = useMemo(() => {
    if (!latestTelemetry) return false;
    if (latestTelemetry.isStale) return true;
    const receivedMs = Date.parse(latestTelemetry.receivedAt);
    if (!Number.isFinite(receivedMs)) return false;
    return nowMs - receivedMs > STALE_AFTER_MS;
  }, [latestTelemetry, nowMs]);

  const runAction = useCallback(
    async <T,>(label: string, fn: () => Promise<T>): Promise<T | null> => {
      try {
        const result = await fn();
        notify(`${label} succeeded.`, 'success');
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Request failed.';
        notify(`${label} failed: ${message}`, 'error');
        return null;
      }
    },
    [notify],
  );

  const value: SystemContextValue = {
    loading,
    apiOnline,
    apiError,
    wsState,
    wsDetail,
    systemStatus,
    latestTelemetry,
    telemetryHistory,
    telemetryMessage,
    isTelemetryStale,
    sensorHealth,
    robotStatus,
    robotSafety,
    fireAssessment,
    missions,
    missionExecutionEnabled,
    incidents,
    diagnostics,
    simulationStatus,
    scenarios,
    activity,
    writeToken,
    setWriteToken,
    preferences,
    updatePreferences,
    toast,
    notify,
    clearToast,
    refreshAll,
    refreshDiagnostics,
    refreshIncidents,
    refreshMissions,
    runAction,
  };

  return <SystemContext.Provider value={value}>{children}</SystemContext.Provider>;
}

export function useSystem(): SystemContextValue {
  const ctx = useContext(SystemContext);
  if (!ctx) throw new Error('useSystem must be used inside SystemProvider');
  return ctx;
}
