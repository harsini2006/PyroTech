export type DataOrigin = 'SIMULATED' | 'HARDWARE_REPORTED' | 'OPERATOR_REPORTED';

export type ScenarioName =
  | 'NORMAL'
  | 'POSSIBLE_FIRE'
  | 'SMOKE_DETECTED'
  | 'CONFLICTING_EVIDENCE'
  | 'SENSOR_FAILURE'
  | 'CAMERA_FAILURE'
  | 'LOW_BATTERY'
  | 'LOW_WATER'
  | 'EMERGENCY_STOP'
  | 'POST_RESPONSE_VERIFICATION';

export interface SensorReadings {
  flameLeft?: number | null;
  flameCenter?: number | null;
  flameRight?: number | null;
  mq2?: number | null;
  dhtTemperature?: number | null;
  humidity?: number | null;
  ds18b20?: number | null;
  ultrasonicDistanceCm?: number | null;
  waterTankLevelPercent?: number | null;
  floatSwitchState?: boolean | null;
  batteryVoltage?: number | null;
}

export interface VisualDetection {
  className: string;
  modelConfidence: number;
  observedAt?: string | null;
}

export interface RobotPosition {
  xM: number;
  yM: number;
  headingDegrees: number;
}

export interface TelemetryRecord {
  sampleId: string;
  deviceId: string;
  capturedAt: string;
  receivedAt: string;
  sequence?: number | null;
  dataOrigin: 'SIMULATED' | 'HARDWARE_REPORTED';
  sensors: SensorReadings;
  detections: VisualDetection[];
  isStale?: boolean;
  scenario?: ScenarioName | null;
  simulationTick?: number | null;
  sensorHealth?: Record<string, string>;
  sensorHeartbeats?: Record<string, string | null>;
  cameraState?: string | null;
  componentStates?: Record<string, string>;
  robotPosition?: RobotPosition | null;
  movementState?: string | null;
  missionPhase?: string | null;
  simulationNotes?: string[];
}

export interface TelemetryLatestResponse {
  available: boolean;
  telemetry: TelemetryRecord | null;
  message: string;
}

export interface SensorHealthResponse {
  status: string;
  dataOrigin?: 'SIMULATED' | 'HARDWARE_REPORTED' | null;
  deviceId?: string | null;
  lastSampleAt?: string | null;
  stale?: boolean | null;
  channelsReceived: string[];
  channelStates: Record<string, string>;
  sensorHeartbeats: Record<string, string | null>;
  note: string;
}

export interface SystemHealthResponse {
  ok: boolean;
  service: string;
}

export interface RobotStatus {
  mode: string;
  adapter: string;
  connectionState: 'not_applicable' | 'unknown' | 'connected' | 'stale' | 'unavailable';
  hardwareConnected?: boolean | null;
  heartbeatAt?: string | null;
  heartbeatAgeSeconds?: number | null;
  reportedComponents: Record<string, string>;
  physicalCommandsEnabled: boolean;
  note: string;
}

export interface RobotSafetyStatus {
  physicalCommandsEnabled: boolean;
  interlocksConfigured: boolean;
  hardwareAcknowledgementAvailable: boolean;
  emergencyStopEndpointAvailable: boolean;
  status: string;
  note: string;
}

export interface SystemStatusResponse {
  service: string;
  mode: 'simulation' | 'hardware';
  database: string;
  telemetry_available: boolean;
  latest_data_origin: string | null;
  robot: RobotStatus;
  physical_commands_enabled: boolean;
}

export interface FireAssessmentResponse {
  status: string;
  data_origin: string | null;
  captured_at?: string;
  visual_detections: VisualDetection[];
  sensor_inputs: SensorReadings | null;
  overall_assessment: string | null;
  recommended_action: string | null;
  explanation: string;
}

export interface MissionRecord {
  missionId: string;
  name: string;
  missionType: 'reconnaissance' | 'inspection' | 'operator_defined';
  status: 'draft';
  operator?: string | null;
  notes?: string | null;
  createdAt: string;
  executionEnabled: boolean;
  note: string;
}

export interface MissionListResponse {
  missions: MissionRecord[];
  executionEnabled: boolean;
}

export interface IncidentRecord {
  incidentId: string;
  category: string;
  title: string;
  description?: string | null;
  deviceId?: string | null;
  occurredAt: string;
  recordedAt: string;
  latitude?: number | null;
  longitude?: number | null;
  evidence: Record<string, string | number | boolean | null>;
  dataOrigin: string;
}

export interface DiagnosticsResponse {
  checked_at: string;
  mode: 'simulation' | 'hardware';
  database: { available: boolean; error_type: string | null };
  adapters: Array<Record<string, unknown>>;
  camera: Record<string, unknown>;
  safety: Record<string, unknown>;
}

export type SimulationLifecycleState =
  | 'STOPPED'
  | 'STARTING'
  | 'RUNNING'
  | 'PAUSED'
  | 'STOPPING'
  | 'ERROR';

export interface SimulationStatus {
  enabled: boolean;
  running: boolean;
  state?: SimulationLifecycleState;
  scenario: ScenarioName;
  tick: number;
  tickIntervalSeconds: number;
  dataOrigin?: string | null;
  missionPhase: string;
  physicalActuatorsEnabled: boolean;
  note: string;
  error?: string | null;
  sensorOverrides: Record<string, number | boolean>;
  sensorFailures: string[];
}

export interface ScenarioDescription {
  scenario: ScenarioName;
  description: string;
  expectedInputs: string[];
  expectedOutputs: string[];
  transitions: string;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(path: string, options: RequestInit = {}, writeToken?: string): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('accept', 'application/json');
  if (options.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  if (writeToken) {
    headers.set('X-API-Token', writeToken);
  }
  const response = await fetch(path, { ...options, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail =
      (typeof payload?.message === 'string' && payload.message) ||
      (typeof payload?.detail === 'string' && payload.detail) ||
      (typeof payload?.error === 'string' && payload.error) ||
      `API request failed (${response.status})`;
    throw new ApiError(detail, response.status);
  }
  return payload as T;
}

export const pyrotechApi = {
  // System
  getHealth: () => requestJson<SystemHealthResponse>('/api/system/health'),
  getSystemStatus: () => requestJson<SystemStatusResponse>('/api/system/status'),
  createWsTicket: (token: string) =>
    requestJson<{ ticket: string; expires_in_seconds: number; single_use: boolean }>(
      '/api/system/ws-ticket',
      { method: 'POST' },
      token,
    ),

  // Sensors & Telemetry
  getLatestTelemetry: () => requestJson<TelemetryLatestResponse>('/api/sensors/latest'),
  getSensorHealth: () => requestJson<SensorHealthResponse>('/api/sensors/health'),

  // Robot & Safety
  getRobotStatus: () => requestJson<RobotStatus>('/api/robot/status'),
  getRobotSafety: () => requestJson<RobotSafetyStatus>('/api/robot/safety'),

  // Fire Intelligence
  getFireAssessment: () => requestJson<FireAssessmentResponse>('/api/fire/assessment'),

  // Missions (drafts only)
  listMissions: () => requestJson<MissionListResponse>('/api/missions'),
  createMissionDraft: (
    payload: { name: string; missionType?: string; operator?: string; notes?: string },
    token: string,
  ) => requestJson<MissionRecord>('/api/missions', { method: 'POST', body: JSON.stringify(payload) }, token),

  // Incidents
  listIncidents: () => requestJson<{ incidents: IncidentRecord[] }>('/api/incidents'),
  createIncident: (
    payload: {
      category: string;
      title: string;
      description?: string;
      deviceId?: string;
      latitude?: number;
      longitude?: number;
      evidence?: Record<string, string | number | boolean | null>;
    },
    token: string,
  ) => requestJson<IncidentRecord>('/api/incidents', { method: 'POST', body: JSON.stringify(payload) }, token),

  // Diagnostics
  getDiagnostics: () => requestJson<DiagnosticsResponse>('/api/diagnostics'),

  // Simulation Controls
  getSimulationStatus: () => requestJson<SimulationStatus>('/api/simulation/status'),
  listScenarios: () => requestJson<{ scenarios: ScenarioDescription[] }>('/api/simulation/scenarios'),
  startSimulation: (token: string, scenario?: ScenarioName) =>
    requestJson<SimulationStatus>(
      '/api/simulation/start',
      { method: 'POST', body: scenario ? JSON.stringify({ scenario }) : undefined },
      token,
    ),
  stopSimulation: (token: string) =>
    requestJson<SimulationStatus>('/api/simulation/stop', { method: 'POST' }, token),
  pauseSimulation: (token: string) =>
    requestJson<SimulationStatus>('/api/simulation/pause', { method: 'POST' }, token),
  resumeSimulation: (token: string) =>
    requestJson<SimulationStatus>('/api/simulation/resume', { method: 'POST' }, token),
  resetSimulation: (token: string) =>
    requestJson<SimulationStatus>('/api/simulation/reset', { method: 'POST' }, token),
  changeScenario: (scenario: ScenarioName, token: string) =>
    requestJson<SimulationStatus>(
      '/api/simulation/scenario',
      { method: 'POST', body: JSON.stringify({ scenario }) },
      token,
    ),
  configureSimulation: (
    config: {
      sensorOverrides?: Record<string, number | boolean>;
      sensorFailures?: string[];
      cameraDisconnected?: boolean;
      arduinoDisconnected?: boolean;
      tickIntervalSeconds?: number;
    },
    token: string,
  ) =>
    requestJson<SimulationStatus>(
      '/api/simulation/config',
      { method: 'POST', body: JSON.stringify(config) },
      token,
    ),
};
