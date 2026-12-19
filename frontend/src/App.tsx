import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Diagnostics, SettingsPage } from './pages/ExtraPages';
import IncidentMapPage from './pages/IncidentMap';
import { ConnectionStatus } from './components/ConnectionStatus';
import { Badge, DataQualityBadge, type BadgeTone } from './components/DataQualityBadge';
import { useSystem, type ActivityEntry } from './context/SystemContext';
import { useMission } from './hooks/useMission';
import { useRobotStatus } from './hooks/useRobotStatus';
import { useTelemetry } from './hooks/useTelemetry';
import { pyrotechApi, type ScenarioName, type TelemetryRecord } from './services/api';
import {
  Activity, AlertOctagon, AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp,
  Bell, Bot, Camera, Check, CheckCircle2, ChevronDown, ChevronRight, CircleHelp,
  ClipboardList, Clock3, Cpu, Crosshair, Flame, Gauge, History, Home, Info,
  LifeBuoy, MapPin, Menu, MoreHorizontal, Pause, Play, Plus, Radio, RotateCcw, Settings,
  ShieldCheck, Siren, SlidersHorizontal, Thermometer, Wifi, Wind, X, Zap,
} from 'lucide-react';

type Page =
  | 'Overview'
  | 'Live Monitoring'
  | 'Fire Intelligence'
  | 'Sensor Health'
  | 'Mission Control'
  | 'Incident Map'
  | 'Incident History'
  | 'System Diagnostics'
  | 'Settings';

const navigation: { name: Page; icon: typeof Home }[] = [
  { name: 'Overview', icon: Home },
  { name: 'Live Monitoring', icon: Radio },
  { name: 'Fire Intelligence', icon: Crosshair },
  { name: 'Sensor Health', icon: Gauge },
  { name: 'Mission Control', icon: Bot },
  { name: 'Incident Map', icon: MapPin },
  { name: 'Incident History', icon: History },
  { name: 'System Diagnostics', icon: Cpu },
  { name: 'Settings', icon: Settings },
];

const ALL_SCENARIOS: ScenarioName[] = [
  'NORMAL',
  'POSSIBLE_FIRE',
  'SMOKE_DETECTED',
  'CONFLICTING_EVIDENCE',
  'SENSOR_FAILURE',
  'CAMERA_FAILURE',
  'LOW_BATTERY',
  'LOW_WATER',
  'EMERGENCY_STOP',
  'POST_RESPONSE_VERIFICATION',
];

function formatNum(value: number | null | undefined, digits = 2, fallback = '—'): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : fallback;
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString('en-GB', { hour12: false });
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function activityIcon(tone: ActivityEntry['tone']) {
  if (tone === 'amber') return AlertTriangle;
  if (tone === 'red') return AlertOctagon;
  if (tone === 'green') return CheckCircle2;
  if (tone === 'muted') return Bot;
  return Activity;
}

function App() {
  const {
    loading,
    apiOnline,
    apiError,
    wsState,
    systemStatus,
    incidents,
    simulationStatus,
    activity,
    preferences,
    toast,
    clearToast,
    notify,
    refreshAll,
  } = useSystem();
  const { isStale } = useTelemetry();
  const { startSimulation, stopSimulation, changeScenario } = useMission();

  const [page, setPage] = useState<Page>('Overview');
  const [clock, setClock] = useState(new Date());
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [dialog, setDialog] = useState<'estop' | 'mission' | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const selectPage = (next: Page) => {
    setPage(next);
    setMobileNavOpen(false);
  };

  const confirmDialog = async () => {
    if (dialog === 'estop') {
      if (systemStatus?.mode === 'simulation' && simulationStatus?.enabled) {
        await changeScenario('EMERGENCY_STOP');
      } else {
        notify('Emergency stop cannot be sent to physical hardware (physical commands disabled).', 'error');
      }
    } else if (dialog === 'mission') {
      if (simulationStatus?.running) {
        await stopSimulation();
      } else {
        await startSimulation();
      }
    }
    setDialog(null);
  };

  const mode = systemStatus?.mode ?? 'simulation';
  const simRunning = simulationStatus?.running ?? false;
  const simScenario = simulationStatus?.scenario ?? 'NORMAL';
  const simTick = simulationStatus?.tick ?? 0;

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup">
          <div className="brand-mark"><Flame size={20} strokeWidth={2.2} /></div>
          <div className="brand-name">Pyro<span>TECH</span><small>ROBOTICS CONTROL</small></div>
          <button className="icon-button mobile-close" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)}><X size={17} /></button>
        </div>
        <div className="workspace-chip">
          <span className="workspace-dot" /> {mode === 'simulation' ? 'SIMULATION UNIT' : 'HARDWARE UNIT'}
          <span className="chevron"><ChevronDown size={13} /></span>
        </div>
        <div className="nav-caption">OPERATIONS</div>
        <nav className="primary-nav" aria-label="Main navigation">
          {navigation.map(({ name, icon: Icon }) => (
            <button key={name} className={`nav-item ${page === name ? 'active' : ''}`} onClick={() => selectPage(name)}>
              <Icon size={17} strokeWidth={1.8} />
              <span>{name}</span>
              {name === 'Incident History' && (
                <span className="nav-count">{String(incidents.length).padStart(2, '0')}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="mission-mini-label">
            <span className="eyebrow">{mode === 'simulation' ? 'SIMULATION STATE' : 'SYSTEM MODE'}</span>
            <MoreHorizontal size={16} />
          </div>
          <div className="mini-mission-title">
            {simScenario.replaceAll('_', ' ')}
            <span className={`status-dot ${simRunning ? 'green-dot' : 'amber-dot'}`} />
          </div>
          <div className="mini-mission-meta">
            {simulationStatus?.missionPhase ?? 'IDLE'} · Tick {simTick}
          </div>
          <div className="progress-track">
            <i style={{ width: simRunning ? '100%' : '0%' }} />
          </div>
          <button className="sidebar-help" onClick={() => setGuideOpen(true)}>
            <CircleHelp size={15} /> Operator guide <ChevronRight size={14} />
          </button>
          <div className="sidebar-foot">
            PYROTECH CONTROL SUITE <span>v1.0.4 · {mode.toUpperCase()}</span>
          </div>
        </div>
      </aside>

      {mobileNavOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}

      <main className="main-shell">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={19} /></button>
            <div className="crumb">CONTROL ROOM <ChevronRight size={13} /> <span>{page.toUpperCase()}</span></div>
          </div>
          <div className="topbar-right">
            <ConnectionStatus />
            <div className="top-divider hide-sm" />
            <div className="top-clock">
              <span>{clock.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()}</span>
              <strong>{clock.toLocaleTimeString('en-GB', { hour12: false })}</strong>
            </div>
            <div className="notification-wrap">
              <button
                className={`icon-button notification-button ${notificationsOpen ? 'selected' : ''}`}
                aria-label="Notifications"
                onClick={() => setNotificationsOpen((value) => !value)}
              >
                <Bell size={17} />{activity.length > 0 && <i />}
              </button>
              {notificationsOpen && (
                <div className="notification-popover">
                  <div className="popover-heading">Notifications <span>{activity.length} recent</span></div>
                  {activity.length ? activity.slice(0, 4).map((item) => (
                    <div className="notification-row" key={item.id}>
                      <span className={`notif-icon ${item.tone === 'amber' || item.tone === 'red' ? 'amber' : 'blue'}`}>
                        <AlertTriangle size={15} />
                      </span>
                      <div>
                        <b>{item.title}</b>
                        <small>{item.detail} · {item.time}</small>
                      </div>
                    </div>
                  )) : (
                    <div className="notification-row">
                      <span className="notif-icon blue"><Info size={15} /></span>
                      <div><b>No recent events</b><small>Events appear as telemetry streams.</small></div>
                    </div>
                  )}
                  <button
                    className="popover-action"
                    onClick={() => { setNotificationsOpen(false); selectPage('Incident History'); }}
                  >
                    View incident history <ChevronRight size={13} />
                  </button>
                </div>
              )}
            </div>
            <button className="operator-chip" onClick={() => selectPage('Settings')}>
              <span className="avatar">OP</span>
              <span className="operator-name">Operator <small>SHIFT A</small></span>
              <ChevronDown size={13} />
            </button>
          </div>
        </header>

        {preferences.showSimulationBanner && (
          <div className="demo-ribbon">
            <Info size={13} />
            <span>
              <b>{mode === 'simulation' ? 'SIMULATION MODE' : 'HARDWARE MODE'}</b> —{' '}
              {apiOnline
                ? `FastAPI connected · Physical actuators disabled`
                : `Backend offline (${apiError ?? 'reconnecting'})`}
              {isStale ? ' · STALE TELEMETRY WARNING' : ''}
            </span>
            <span className={`simulation-stream-status ${wsState === 'connected' ? 'connected' : 'offline'}`}>
              {wsState === 'connected'
                ? mode === 'simulation'
                  ? simRunning
                    ? `SIM · ${simScenario} · TICK ${simTick}`
                    : 'SIM · READY · IDLE'
                  : 'HW WS · LIVE'
                : `WS · ${wsState.toUpperCase()}`}
            </span>
            <button onClick={() => void refreshAll()}>Refresh</button>
          </div>
        )}

        {loading && (
          <div className="map-message map-notice" style={{ margin: '12px 24px 0' }}>
            Loading initial telemetry, robot status, and mission data from FastAPI…
          </div>
        )}
        {!loading && !apiOnline && (
          <div className="map-message map-error" role="alert" style={{ margin: '12px 24px 0' }}>
            <AlertTriangle size={15} />
            <span>FastAPI backend is unreachable ({apiError ?? 'connection refused'}). Retrying automatically…</span>
          </div>
        )}
        {isStale && (
          <div className="map-message map-online-warning" role="status" style={{ margin: '12px 24px 0' }}>
            <AlertTriangle size={15} />
            <span>Telemetry is stale (no new sample received within 15 seconds). Readings shown are the last persisted sample.</span>
          </div>
        )}

        <div className="page-content">
          {page === 'Overview' && <Overview onNavigate={selectPage} />}
          {page === 'Live Monitoring' && <LiveMonitoring />}
          {page === 'Fire Intelligence' && <FireIntelligence />}
          {page === 'Sensor Health' && <SensorHealth />}
          {page === 'Mission Control' && <MissionControl onDialog={setDialog} />}
          {page === 'Incident Map' && <IncidentMapPage />}
          {page === 'Incident History' && <IncidentHistory />}
          {page === 'System Diagnostics' && <Diagnostics />}
          {page === 'Settings' && <SettingsPage />}
        </div>

        <footer className="global-footer">
          <span>
            <span className={`tiny-dot ${apiOnline ? 'green-dot' : 'red-dot'}`} />
            {mode === 'simulation'
              ? ' SIMULATION DATA CLEARLY LABELED · PHYSICAL ACTUATORS DISABLED'
              : ' HARDWARE TELEMETRY MODE · PHYSICAL ACTUATORS DISABLED'}
          </span>
          <span>PyroTECH CONTROL SUITE <b>·</b> SEE → THINK → ACT → VERIFY</span>
        </footer>
      </main>

      {dialog && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setDialog(null); }}>
          <section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
            <div className={`modal-icon ${dialog === 'estop' ? 'danger' : 'amber'}`}>
              {dialog === 'estop' ? <Siren size={20} /> : <Bot size={20} />}
            </div>
            <button className="icon-button modal-close" aria-label="Close dialog" onClick={() => setDialog(null)}><X size={17} /></button>
            <div className="eyebrow">SAFETY CONFIRMATION · {mode.toUpperCase()}</div>
            <h2 id="dialog-title">
              {dialog === 'estop'
                ? 'Trigger simulated emergency stop?'
                : simRunning
                  ? 'Stop simulation loop?'
                  : 'Start simulation loop?'}
            </h2>
            <p>
              {dialog === 'estop'
                ? 'This switches the simulation engine to the EMERGENCY_STOP scenario. Physical actuators remain disabled.'
                : 'Controls the deterministic FastAPI simulation engine. Physical hardware is not actuated.'}
            </p>
            <div className="modal-warning">
              <AlertTriangle size={15} />
              <span>Physical actuator commands are disabled by backend safety policy.</span>
            </div>
            <div className="modal-actions">
              <button className="button-secondary" onClick={() => setDialog(null)}>Cancel</button>
              <button className={dialog === 'estop' ? 'button-danger' : 'button-primary'} onClick={() => void confirmDialog()}>
                {dialog === 'estop' ? 'Confirm Emergency Stop' : simRunning ? 'Stop Simulation' : 'Start Simulation'}
              </button>
            </div>
          </section>
        </div>
      )}

      {guideOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setGuideOpen(false); }}>
          <section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="guide-title">
            <button className="icon-button modal-close" aria-label="Close guide" onClick={() => setGuideOpen(false)}><X size={17} /></button>
            <div className="eyebrow">PYROTECH OPERATOR GUIDE</div>
            <h2 id="guide-title">Quick start</h2>
            <p>
              1. Enter your <code>PYROTECH_WRITE_TOKEN</code> in <b>Settings</b> to authorize simulation controls, mission drafts, and incident logging.<br />
              2. Use <b>Mission Control</b> to start, stop, reset, or switch among the 10 deterministic scenarios.<br />
              3. Monitor live WebSocket telemetry, timestamps, and fault states across <b>Overview</b>, <b>Live Monitoring</b>, <b>Fire Intelligence</b>, and <b>Sensor Health</b>.
            </p>
            <div className="modal-actions">
              <button className="button-primary" onClick={() => { setGuideOpen(false); selectPage('Settings'); }}>Open Settings</button>
              <button className="button-secondary" onClick={() => setGuideOpen(false)}>Close</button>
            </div>
          </section>
        </div>
      )}

      {toast && (
        <div className="toast-message" role="status">
          <Info size={16} />
          <span>{toast.text}</span>
          <button aria-label="Dismiss message" onClick={clearToast}><X size={15} /></button>
        </div>
      )}
    </div>
  );
}

function PageHeading({ eyebrow, title, description, right }: { eyebrow: string; title: string; description: string; right?: ReactNode }) {
  return (
    <div className="page-heading">
      <div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>
      {right && <div className="heading-actions">{right}</div>}
    </div>
  );
}

function PanelTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <div className="panel-title-row"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>;
}

function Overview({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const { apiOnline, simulationStatus, activity } = useSystem();
  const {
    telemetry,
    isStale,
    fireAssessment,
    reportingChannelsCount,
    totalChannelsCount,
    failedChannels,
  } = useTelemetry();
  const { cameraState, movementState } = useRobotStatus();

  const sensors = telemetry?.sensors;
  const detections = telemetry?.detections ?? [];
  const fireDet = detections.find((d) => d.className.toLowerCase() === 'fire');
  const missionPhase = telemetry?.missionPhase ?? simulationStatus?.missionPhase ?? 'IDLE';

  return (
    <>
      <PageHeading
        eyebrow={`${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).toUpperCase()} / SHIFT A`}
        title="Command overview"
        description="Live operational picture from FastAPI telemetry and WebSocket event stream"
        right={
          <button className="button-secondary compact" onClick={() => onNavigate('Live Monitoring')}>
            <Radio size={15} /> Open live view
          </button>
        }
      />

      {failedChannels.length > 0 && (
        <div className="global-alert">
          <div className="alert-mark"><AlertTriangle size={17} /></div>
          <div>
            <strong>Sensor fault detected · {failedChannels.join(', ')}</strong>
            <span>Channel heartbeat missing or unavailable. Inspect Sensor Health before relying on readings.</span>
          </div>
          <Badge tone="red">SENSOR FAULT</Badge>
          <button className="text-action" onClick={() => onNavigate('Sensor Health')}>Inspect health <ChevronRight size={14} /></button>
        </div>
      )}

      {fireDet && (
        <div className="global-alert">
          <div className="alert-mark"><AlertTriangle size={17} /></div>
          <div>
            <strong>Visual fire cue detected ({(fireDet.modelConfidence * 100).toFixed(0)}%)</strong>
            <span>Review multi-sensor corroboration in Fire Intelligence. Physical actuators remain disabled.</span>
          </div>
          <DataQualityBadge dataOrigin={telemetry?.dataOrigin} isStale={isStale} apiOnline={apiOnline} />
          <button className="text-action" onClick={() => onNavigate('Fire Intelligence')}>Review assessment <ChevronRight size={14} /></button>
        </div>
      )}

      <div className="kpi-grid">
        <KpiCard
          label="ROBOT STATUS"
          value={movementState ? movementState.replaceAll('_', ' ') : 'Standby'}
          detail={telemetry ? `Origin: ${telemetry.dataOrigin}` : 'Waiting for telemetry'}
          icon={Bot}
          tone={missionPhase.includes('EMERGENCY') ? 'red' : 'cyan'}
          status={telemetry?.dataOrigin ?? (apiOnline ? 'READY' : 'OFFLINE')}
        />
        <KpiCard
          label="FIRE INDICATORS"
          value={detections.length ? `${detections.length} visual cue(s)` : 'None'}
          detail={fireAssessment?.status.replaceAll('_', ' ') ?? 'No assessment'}
          icon={Flame}
          tone={fireDet ? 'amber' : 'green'}
          status={fireDet ? 'REVIEW' : 'CLEAR'}
        />
        <KpiCard
          label="SENSOR CHANNELS"
          value={`${reportingChannelsCount} / ${totalChannelsCount}`}
          detail={failedChannels.length ? `${failedChannels.length} faulted` : 'Channels reporting'}
          icon={Gauge}
          tone={failedChannels.length ? 'amber' : 'green'}
          status={failedChannels.length ? 'DEGRADED' : 'NOMINAL'}
        />
        <KpiCard
          label="MISSION PHASE"
          value={missionPhase.replaceAll('_', ' ')}
          detail={simulationStatus?.running ? `${simulationStatus.scenario} · tick ${simulationStatus.tick}` : 'Idle'}
          icon={ClipboardList}
          tone="blue"
          status={simulationStatus?.running ? 'RUNNING' : 'IDLE'}
        />
        <KpiCard
          label="BATTERY"
          value={sensors?.batteryVoltage != null ? `${formatNum(sensors.batteryVoltage, 2)} V` : '—'}
          detail={sensors?.batteryVoltage != null && sensors.batteryVoltage < 11.2 ? 'Low voltage threshold' : 'Nominal voltage'}
          icon={Zap}
          tone={sensors?.batteryVoltage != null && sensors.batteryVoltage < 11.2 ? 'amber' : 'green'}
          status={telemetry?.dataOrigin === 'SIMULATED' ? 'SIMULATED' : 'REPORTED'}
        />
        <KpiCard
          label="WATER TANK"
          value={sensors?.waterTankLevelPercent != null ? `${formatNum(sensors.waterTankLevelPercent, 1)}%` : '—'}
          detail={`Float switch: ${sensors?.floatSwitchState === undefined || sensors?.floatSwitchState === null ? '—' : String(sensors.floatSwitchState)}`}
          icon={Wind}
          tone={sensors?.waterTankLevelPercent != null && sensors.waterTankLevelPercent < 25 ? 'amber' : 'blue'}
          status="PUMP DISABLED"
        />
      </div>

      <DeviceTelemetryPanel telemetry={telemetry} apiOnline={apiOnline} isStale={isStale} />

      <div className="overview-main-grid">
        <section className="panel camera-panel">
          <PanelTitle
            title="Camera feed"
            subtitle={cameraState}
            action={<DataQualityBadge dataOrigin={telemetry?.dataOrigin} isStale={isStale} apiOnline={apiOnline} />}
          />
          <CameraScene compact cameraState={cameraState} detections={detections} capturedAt={telemetry?.capturedAt} />
          <div className="camera-footer">
            <span><Camera size={14} /> {cameraState}</span>
            <span>Frame {formatTime(telemetry?.capturedAt)}</span>
            <button className="inline-link" onClick={() => onNavigate('Live Monitoring')}>Expand feed <ChevronRight size={13} /></button>
          </div>
        </section>

        <section className="panel intel-summary">
          <PanelTitle
            title="Fire intelligence"
            subtitle="Multi-source evidence summary"
            action={<button className="icon-button small" aria-label="Open fire intelligence" onClick={() => onNavigate('Fire Intelligence')}><ChevronRight size={16} /></button>}
          />
          <div className="classification-line">
            <div>
              <span className="eyebrow">BACKEND ASSESSMENT STATUS</span>
              <strong className="classification-value">
                <span className="pulse-dot" /> {(fireAssessment?.status ?? 'no_data').replaceAll('_', ' ')}
              </strong>
            </div>
            <DataQualityBadge dataOrigin={fireAssessment?.data_origin ?? telemetry?.dataOrigin} isStale={isStale} apiOnline={apiOnline} />
          </div>
          <div className="confidence-split">
            <div>
              <span>YOLO FIRE CLASS</span>
              <strong>{fireDet ? formatNum(fireDet.modelConfidence, 2) : '—'} <small>model confidence</small></strong>
              <div className="meter"><i className="meter-amber" style={{ width: `${(fireDet?.modelConfidence ?? 0) * 100}%` }} /></div>
            </div>
            <div>
              <span>CENTRE FLAME IR</span>
              <strong>{formatNum(sensors?.flameCenter, 2)} <small>raw relative</small></strong>
              <div className="meter"><i className="meter-amber" style={{ width: `${Math.min(100, (sensors?.flameCenter ?? 0) * 100)}%` }} /></div>
            </div>
          </div>
          <div className="decision-note">
            <span className="eyebrow">EXPLANATION</span>
            <p>{fireAssessment?.explanation ?? 'No telemetry assessment available yet.'}</p>
          </div>
          <button className="button-secondary full-width" onClick={() => onNavigate('Fire Intelligence')}>
            View decision explanation <ChevronRight size={14} />
          </button>
        </section>
      </div>

      <div className="overview-lower-grid">
        <section className="panel environment-panel">
          <PanelTitle
            title="Environment & sensors"
            subtitle={`Captured: ${formatTime(telemetry?.capturedAt)}`}
            action={<button className="inline-link" onClick={() => onNavigate('Sensor Health')}>Sensor health <ChevronRight size={13} /></button>}
          />
          <div className="environment-values">
            <EnvironmentValue label="AMBIENT TEMP" value={formatNum(sensors?.dhtTemperature, 1)} unit="°C" icon={Thermometer} tone="amber" detail="DHT11" />
            <EnvironmentValue label="HUMIDITY" value={formatNum(sensors?.humidity, 0)} unit="% RH" icon={Wind} tone="cyan" detail="DHT11" />
            <EnvironmentValue label="GAS / SMOKE" value={formatNum(sensors?.mq2, 0)} unit="raw" icon={Activity} tone="amber" detail="MQ-2 · uncalibrated" />
          </div>
          <div className="flame-sensor-row">
            <span className="eyebrow">IR FLAME ARRAY</span>
            {[
              { label: 'Left', val: sensors?.flameLeft, color: 'cyan' },
              { label: 'Centre', val: sensors?.flameCenter, color: 'amber' },
              { label: 'Right', val: sensors?.flameRight, color: 'amber' },
            ].map((item) => (
              <div key={item.label} className="flame-mini">
                <span>{item.label}</span>
                <strong className={item.color}>{formatNum(item.val, 2)}</strong>
                <i className="bar-track"><b className={item.color} style={{ width: `${Math.min(100, (item.val ?? 0) * 100)}%` }} /></i>
              </div>
            ))}
          </div>
        </section>

        <section className="panel activity-panel">
          <PanelTitle
            title="Recent activity"
            subtitle="Live WebSocket events"
            action={<button className="icon-button small" aria-label="Open incident history" onClick={() => onNavigate('Incident History')}><ChevronRight size={16} /></button>}
          />
          <div className="activity-list">
            {activity.length ? activity.slice(0, 5).map((item, index) => {
              const Icon = activityIcon(item.tone);
              return (
                <div className="activity-item" key={item.id}>
                  <div className={`activity-icon ${item.tone}`}><Icon size={14} /></div>
                  <div className="activity-copy"><b>{item.title}</b><span>{item.detail}</span></div>
                  <time>{item.time}</time>
                  {index < Math.min(4, activity.length - 1) && <i className="activity-line" />}
                </div>
              );
            }) : (
              <div className="activity-item">
                <div className="activity-icon muted"><Info size={14} /></div>
                <div className="activity-copy"><b>No events yet</b><span>Start simulation or send telemetry to stream live events.</span></div>
                <time>—</time>
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

function DeviceTelemetryPanel({ telemetry, apiOnline, isStale }: { telemetry: TelemetryRecord | null; apiOnline: boolean; isStale: boolean }) {
  const labels: Record<string, { label: string; unit: string }> = {
    flameLeft: { label: 'Flame IR · Left', unit: 'raw' },
    flameCenter: { label: 'Flame IR · Centre', unit: 'raw' },
    flameRight: { label: 'Flame IR · Right', unit: 'raw' },
    mq2: { label: 'MQ-2', unit: 'raw · calibration required' },
    dhtTemperature: { label: 'DHT11 temperature', unit: '°C' },
    humidity: { label: 'DHT11 humidity', unit: '% RH' },
    ds18b20: { label: 'DS18B20 temperature', unit: '°C' },
    ultrasonicDistanceCm: { label: 'Ultrasonic distance', unit: 'cm' },
    waterTankLevelPercent: { label: 'Water tank level', unit: '%' },
    floatSwitchState: { label: 'Float switch', unit: 'boolean' },
    batteryVoltage: { label: 'Battery voltage', unit: 'V' },
  };
  return (
    <section className="panel device-telemetry-panel">
      <div className="panel-title-row">
        <div>
          <h2>Latest telemetry sample</h2>
          <p>Live readings from FastAPI & WebSocket stream, labeled by origin.</p>
        </div>
        <DataQualityBadge dataOrigin={telemetry?.dataOrigin} isStale={isStale} apiOnline={apiOnline} />
      </div>
      {telemetry ? (
        <>
          <div className="device-telemetry-meta">
            <span>DEVICE <b>{telemetry.deviceId}</b></span>
            <span>CAPTURED <b>{formatDateTime(telemetry.capturedAt)}</b></span>
            <span>RECEIVED <b>{formatDateTime(telemetry.receivedAt)}</b></span>
            {telemetry.scenario && <span>SCENARIO <b>{telemetry.scenario} (tick {telemetry.simulationTick ?? 0})</b></span>}
          </div>
          <div className="device-telemetry-grid">
            {Object.entries(telemetry.sensors).map(([key, value]) => (
              <div key={key}>
                <span>{labels[key]?.label ?? key}</span>
                <strong>{value === null || value === undefined ? 'FAILED' : String(value)}</strong>
                <small>{labels[key]?.unit ?? 'value'}</small>
              </div>
            ))}
          </div>
          <div className="device-detections">
            <span>VISION DETECTIONS</span>
            {telemetry.detections.length
              ? telemetry.detections.map((d, i) => (
                  <Badge key={`${d.className}-${i}`} tone="blue">
                    {d.className} · {(d.modelConfidence * 100).toFixed(0)}%
                  </Badge>
                ))
              : <span>No detections in this sample.</span>}
          </div>
        </>
      ) : (
        <div className="device-telemetry-empty">
          <span>{apiOnline ? 'API is ready. No telemetry sample received yet.' : 'Start the FastAPI backend to receive telemetry.'}</span>
          <small>In simulation mode, start the simulator from Mission Control to stream deterministic telemetry.</small>
        </div>
      )}
    </section>
  );
}

function KpiCard({ label, value, detail, icon: Icon, tone, status }: { label: string; value: string; detail: string; icon: typeof Home; tone: string; status: string }) {
  return (
    <div className="kpi-card">
      <div className="kpi-top"><span>{label}</span><div className={`kpi-icon ${tone}`}><Icon size={16} /></div></div>
      <div className={`kpi-value ${tone === 'amber' ? 'text-amber' : ''}`}>{value}</div>
      <div className="kpi-bottom"><span>{detail}</span><i className={`kpi-status ${tone}`}>{status}</i></div>
    </div>
  );
}

function EnvironmentValue({ label, value, unit, icon: Icon, tone, detail }: { label: string; value: string; unit: string; icon: typeof Home; tone: string; detail: string }) {
  return (
    <div className="environment-value">
      <div className={`env-icon ${tone}`}><Icon size={16} /></div>
      <span className="eyebrow">{label}</span>
      <strong>{value}<small>{unit}</small></strong>
      <span className="env-detail">{detail}</span>
    </div>
  );
}

function CameraScene({
  compact = false,
  cameraState,
  detections = [],
  capturedAt,
}: {
  compact?: boolean;
  cameraState: string;
  detections?: Array<{ className: string; modelConfidence: number }>;
  capturedAt?: string | null;
}) {
  const disconnected = cameraState.toUpperCase().includes('DISCONNECTED');
  return (
    <div className={`camera-scene camera-placeholder ${compact ? 'camera-compact' : ''}`} role="status">
      <Camera size={24} aria-hidden="true" />
      <strong>{disconnected ? 'Camera OFFLINE' : 'No live video stream attached'}</strong>
      <span>
        {disconnected
          ? 'Camera link is OFFLINE in current scenario/configuration.'
          : detections.length
            ? `YOLO outputs: ${detections.map((d) => `${d.className} (${(d.modelConfidence * 100).toFixed(0)}%)`).join(', ')}`
            : 'Camera telemetry active; no YOLO detections in current frame.'}
      </span>
      <small>{disconnected ? `OFFLINE · ${cameraState}` : cameraState} · {capturedAt ? `FRAME ${formatTime(capturedAt)}` : 'NO FRAME'}</small>
    </div>
  );
}

function TrendChart({
  valuesA,
  valuesB,
  color = '#59bfd5',
  height = 150,
}: {
  valuesA: number[];
  valuesB?: number[];
  color?: string;
  height?: number;
}) {
  const ptsA = valuesA.length ? valuesA : [0, 0];
  const all = [...ptsA, ...(valuesB ?? [])];
  const minVal = Math.min(...all, 0);
  const maxVal = Math.max(...all, 1);
  const span = Math.max(1, maxVal - minVal);

  const toPoints = (arr: number[]) =>
    arr
      .map((val, idx) => {
        const x = arr.length === 1 ? 24 : 24 + (idx / (arr.length - 1)) * 504;
        const y = 135 - ((val - minVal) / span) * 115;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const lineA = toPoints(ptsA);
  const lineB = valuesB && valuesB.length ? toPoints(valuesB) : null;

  return (
    <div className="chart-wrap" style={{ height }}>
      <div className="chart-y-labels">
        <span>{maxVal.toFixed(0)}</span>
        <span>{((maxVal + minVal) / 2).toFixed(0)}</span>
        <span>{minVal.toFixed(0)}</span>
      </div>
      <svg viewBox="0 0 550 145" preserveAspectRatio="none" role="img" aria-label="Live telemetry trend">
        <polyline points={lineA} fill="none" stroke={color} strokeWidth="2.3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        {lineB && (
          <polyline points={lineB} fill="none" stroke="#708391" strokeWidth="1.5" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        )}
      </svg>
      <div className="chart-x-labels">
        <span>OLDEST</span>
        <span>RECENT ({ptsA.length} samples)</span>
        <span>NOW</span>
      </div>
    </div>
  );
}

function LiveMonitoring() {
  const { apiOnline } = useSystem();
  const { telemetry, history, isStale } = useTelemetry();
  const { raspberryPiState, arduinoState, cameraState, robotStatus, position, movementState } = useRobotStatus();

  const sensors = telemetry?.sensors;
  const detections = telemetry?.detections ?? [];

  const dsSeries = history.map((r) => r.sensors.ds18b20 ?? 0);
  const dhtSeries = history.map((r) => r.sensors.dhtTemperature ?? 0);
  const mq2Series = history.map((r) => r.sensors.mq2 ?? 0);

  return (
    <>
      <PageHeading
        eyebrow={`REAL-TIME TELEMETRY · ${telemetry?.dataOrigin ?? 'WAITING'}`}
        title="Live monitoring"
        description="Live camera inference, environmental trends and robot connectivity."
        right={<DataQualityBadge dataOrigin={telemetry?.dataOrigin} isStale={isStale} apiOnline={apiOnline} />}
      />
      <div className="live-layout">
        <section className="panel live-camera-panel">
          <PanelTitle
            title="Front camera · CAM-01"
            subtitle={`State: ${cameraState}`}
            action={
              <span className="camera-status">
                <span className={`status-dot ${cameraState.includes('DISCONNECTED') ? 'red-dot' : 'green-dot'}`} />
                {cameraState}
              </span>
            }
          />
          <CameraScene cameraState={cameraState} detections={detections} capturedAt={telemetry?.capturedAt} />
          <div className="detection-legend">
            {detections.length ? (
              detections.map((d, i) => (
                <span key={`${d.className}-${i}`}>
                  <i className={`legend-box ${d.className.toLowerCase() === 'fire' ? 'fire' : 'person'}`} />
                  {d.className} · {d.modelConfidence.toFixed(2)}
                </span>
              ))
            ) : (
              <span className="muted">No YOLO detections in current frame</span>
            )}
            <span className="muted">Frame {formatTime(telemetry?.capturedAt)}</span>
          </div>
        </section>

        <section className="panel telemetry-panel">
          <PanelTitle title="Environment" subtitle={`Updated ${formatTime(telemetry?.receivedAt)}`} />
          <div className="telemetry-readings">
            <div>
              <span>DS18B20 PROBE</span>
              <strong className="text-amber">{formatNum(sensors?.ds18b20, 1)}<small>°C</small></strong>
              <small>{telemetry?.sensorHealth?.ds18b20 ?? '—'}</small>
            </div>
            <div>
              <span>DHT11 AMBIENT</span>
              <strong>{formatNum(sensors?.dhtTemperature, 1)}<small>°C</small></strong>
              <small>Humidity {formatNum(sensors?.humidity, 0)}% RH</small>
            </div>
            <div>
              <span>MQ-2 · GAS / SMOKE</span>
              <strong className="text-amber">{formatNum(sensors?.mq2, 0)}<small>raw</small></strong>
              <small>Ultrasonic {formatNum(sensors?.ultrasonicDistanceCm, 0)} cm</small>
            </div>
          </div>
          <div className="chart-panel-heading"><span>Temperature trend</span><span>LIVE BUFFER</span></div>
          <TrendChart valuesA={dsSeries} valuesB={dhtSeries} height={150} />
          <div className="chart-legend">
            <span><i className="legend-line cyan-line" /> DS18B20 probe</span>
            <span><i className="legend-line grey-line" /> DHT11 ambient</span>
          </div>
          <div className="chart-panel-heading gas-chart-title"><span>MQ-2 relative response</span><span>LIVE BUFFER</span></div>
          <TrendChart valuesA={mq2Series} color="#e6a438" height={116} />
        </section>

        <section className="panel flame-panel">
          <PanelTitle title="Directional flame array" subtitle="IR sensor relative response · live" />
          <div className="flame-dials">
            {[
              { name: 'Left', key: 'flame_left', val: sensors?.flameLeft, color: 'cyan' },
              { name: 'Centre', key: 'flame_center', val: sensors?.flameCenter, color: 'amber' },
              { name: 'Right', key: 'flame_right', val: sensors?.flameRight, color: 'amber' },
            ].map((item) => {
              const health = telemetry?.sensorHealth?.[item.key] ?? 'unknown';
              const pct = item.val != null ? Math.round(Math.min(1, Math.max(0, item.val)) * 100) : 0;
              return (
                <div className="flame-dial" key={item.key}>
                  <div className={`dial-ring ${item.color}`} style={{ '--dial': `${pct}%` } as React.CSSProperties}>
                    <span>{item.val != null ? pct : '—'}<small>{item.val != null ? '%' : ''}</small></span>
                  </div>
                  <b>{item.name}</b>
                  <span>{health}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="panel connection-panel">
          <PanelTitle title="Robot connectivity" subtitle={`Mode: ${robotStatus?.mode ?? 'simulation'}`} />
          <div className="connection-detail">
            <div className="device-icon"><Bot size={18} /></div>
            <div>
              <b>Response robot</b>
              <span>{movementState ?? 'STATIONARY'} · {position ? `(${position.xM}, ${position.yM}) @ ${position.headingDegrees}°` : 'No position'}</span>
            </div>
            <DataQualityBadge dataOrigin={telemetry?.dataOrigin} isStale={isStale} apiOnline={apiOnline} />
          </div>
          <div className="connection-detail">
            <div className="device-icon"><Cpu size={18} /></div>
            <div><b>Raspberry Pi 4 · CV</b><span>Camera: {cameraState}</span></div>
            <Badge tone={raspberryPiState.includes('AVAILABLE') ? 'green' : 'amber'}>{raspberryPiState}</Badge>
          </div>
          <div className="connection-detail">
            <div className="device-icon"><Wifi size={18} /></div>
            <div><b>Arduino UNO R4 WiFi</b><span>Last sample: {formatTime(telemetry?.receivedAt)}</span></div>
            <Badge tone={arduinoState.includes('DISCONNECTED') ? 'red' : arduinoState.includes('AVAILABLE') ? 'green' : 'amber'}>{arduinoState}</Badge>
          </div>
        </section>
      </div>
    </>
  );
}

function FireIntelligence() {
  const { apiOnline, simulationStatus } = useSystem();
  const { telemetry, isStale, fireAssessment, failedChannels } = useTelemetry();
  const [expandedStage, setExpandedStage] = useState('THINK');

  const sensors = telemetry?.sensors;
  const detections = telemetry?.detections ?? [];
  const flameVals = [sensors?.flameLeft, sensors?.flameCenter, sensors?.flameRight].filter(
    (v): v is number => typeof v === 'number',
  );
  const elevatedFlames = flameVals.filter((v) => v >= 0.5).length;

  const channelRows = [
    { short: 'FLAME-L', val: formatNum(sensors?.flameLeft, 2), unit: 'raw', health: telemetry?.sensorHealth?.flame_left ?? 'unknown' },
    { short: 'FLAME-C', val: formatNum(sensors?.flameCenter, 2), unit: 'raw', health: telemetry?.sensorHealth?.flame_center ?? 'unknown' },
    { short: 'FLAME-R', val: formatNum(sensors?.flameRight, 2), unit: 'raw', health: telemetry?.sensorHealth?.flame_right ?? 'unknown' },
    { short: 'MQ-2', val: formatNum(sensors?.mq2, 0), unit: 'raw', health: telemetry?.sensorHealth?.mq2 ?? 'unknown' },
    { short: 'DHT11', val: formatNum(sensors?.dhtTemperature, 1), unit: '°C', health: telemetry?.sensorHealth?.dht_temperature ?? 'unknown' },
    { short: 'DS18B20', val: formatNum(sensors?.ds18b20, 1), unit: '°C', health: telemetry?.sensorHealth?.ds18b20 ?? 'unknown' },
  ];

  const steps = [
    {
      key: 'SEE',
      title: 'Visual + sensor input',
      time: formatTime(telemetry?.capturedAt),
      summary: detections.length
        ? `${detections.length} visual detection(s) and ${channelRows.length - failedChannels.length} reporting sensor channels.`
        : 'Sensor snapshot received; no visual detections in current frame.',
      input: `Detections: ${detections.map((d) => `${d.className} ${d.modelConfidence.toFixed(2)}`).join(', ') || 'none'}`,
      processing: 'Raw sensor readings and YOLO outputs exposed without fabricated fusion scores.',
      output: `${elevatedFlames} of 3 flame channels >= 0.50`,
    },
    {
      key: 'THINK',
      title: 'Confidence-aware assessment',
      time: formatTime(telemetry?.receivedAt),
      summary: fireAssessment?.explanation ?? 'Waiting for backend assessment.',
      input: `Status: ${fireAssessment?.status ?? 'no_data'}`,
      processing: 'Compare independent cues and channel health; keep model confidence separate from overall assessment.',
      output: `Mission phase: ${telemetry?.missionPhase ?? simulationStatus?.missionPhase ?? 'IDLE'}`,
    },
    {
      key: 'ACT',
      title: 'Safety lockout',
      time: 'Enforced',
      summary: 'Physical actuators remain disabled by backend safety policy.',
      input: 'No autonomous spray or motor command is issued.',
      processing: 'Operator review required for any escalation.',
      output: 'physical_commands_enabled = false',
    },
    {
      key: 'VERIFY',
      title: 'Outcome verification',
      time: simulationStatus?.scenario === 'POST_RESPONSE_VERIFICATION' ? formatTime(telemetry?.receivedAt) : 'Pending',
      summary:
        simulationStatus?.scenario === 'POST_RESPONSE_VERIFICATION'
          ? 'Running POST_RESPONSE_VERIFICATION scripted scenario (simulation only).'
          : 'No physical suppression verification performed.',
      input: 'Post-response verification telemetry',
      processing: 'Requires physical hardware feedback outside simulation.',
      output: telemetry?.missionPhase ?? 'Not performed',
    },
  ];

  return (
    <>
      <PageHeading
        eyebrow="EXPLAINABLE MULTI-SENSOR DECISION SUPPORT"
        title="Fire intelligence"
        description="Inspect live visual detections, sensor corroboration, and backend assessment."
        right={<DataQualityBadge dataOrigin={fireAssessment?.data_origin ?? telemetry?.dataOrigin} isStale={isStale} apiOnline={apiOnline} />}
      />

      <div className="intelligence-banner">
        <div className="intelligence-shield"><ShieldCheck size={20} /></div>
        <div>
          <b>Confidence-aware, not confidence-blind</b>
          <span>{fireAssessment?.explanation ?? 'Connect to FastAPI to inspect live multi-sensor evidence.'}</span>
        </div>
        <Info size={16} />
      </div>

      <div className="intelligence-grid">
        <section className="panel visual-intel-panel">
          <PanelTitle title="01 · Visual intelligence" subtitle={`Camera: ${telemetry?.cameraState ?? 'UNKNOWN'}`} />
          <div className="visual-intel-content">
            <div className="visual-stats">
              {detections.length ? detections.map((d, i) => (
                <div className="visual-result-row" key={`${d.className}-${i}`}>
                  <span className="class-chip fire-chip"><Flame size={14} /> {d.className.toUpperCase()}</span>
                  <strong>{d.modelConfidence.toFixed(2)}</strong>
                  <span>YOLO model confidence</span>
                </div>
              )) : (
                <div className="visual-result-row">
                  <span className="class-chip smoke-chip">NONE</span>
                  <strong>—</strong>
                  <span>No detections in current frame</span>
                </div>
              )}
            </div>
            <div className="camera-mini-wrap">
              <CameraScene compact cameraState={telemetry?.cameraState ?? 'UNKNOWN'} detections={detections} capturedAt={telemetry?.capturedAt} />
            </div>
          </div>
        </section>

        <section className="panel assessment-panel">
          <PanelTitle title="02 · Multi-sensor assessment" subtitle="Live channel readings and health" />
          <div className="assessment-table">
            <div className="assessment-head"><span>CHANNEL</span><span>READING</span><span>HEALTH</span><span>ORIGIN</span></div>
            {channelRows.map((row) => (
              <div className="assessment-row" key={row.short}>
                <span><i className={`table-dot ${row.health === 'failed' ? 'red' : 'cyan'}`} />{row.short}</span>
                <b>{row.val} <small>{row.unit}</small></b>
                <span className={row.health === 'failed' || row.health === 'unavailable' ? 'text-amber' : 'text-green'}>{row.health}</span>
                <span>{telemetry?.dataOrigin ?? '—'}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel confidence-panel">
          <PanelTitle title="03 · Evidence summary" subtitle="Distinct evidence; no unverified aggregate score" />
          <div className="confidence-cards">
            <div className="confidence-card">
              <span className="eyebrow">VISUAL CUES</span>
              <strong className="text-amber">{detections.length}</strong>
              <span>YOLO detections reported</span>
            </div>
            <div className="confidence-card">
              <span className="eyebrow">FLAME CORROBORATION</span>
              <strong>{elevatedFlames} / 3</strong>
              <span>Flame channels ≥ 0.50</span>
            </div>
            <div className="confidence-card overall">
              <span className="eyebrow">MISSION PHASE</span>
              <strong>{telemetry?.missionPhase ?? simulationStatus?.missionPhase ?? 'IDLE'}</strong>
              <Badge tone="amber">NO AUTO ACTUATION</Badge>
            </div>
          </div>
        </section>

        <section className="panel timeline-panel">
          <PanelTitle title="04 · Intelligence timeline" subtitle="SEE → THINK → ACT → VERIFY" />
          <div className="intelligence-timeline">
            {steps.map((step, index) => (
              <div className={`timeline-stage ${expandedStage === step.key ? 'expanded' : ''}`} key={step.key}>
                <button className="timeline-stage-head" onClick={() => setExpandedStage(expandedStage === step.key ? '' : step.key)}>
                  <span className={`stage-index ${index < 3 ? 'stage-ready' : ''}`}>{index < 3 ? <Check size={14} /> : '04'}</span>
                  <span className="stage-name"><b>{step.key}</b><small>{step.title}</small></span>
                  <span className="stage-time">{step.time}</span>
                  <ChevronDown size={16} />
                </button>
                {expandedStage === step.key && (
                  <div className="stage-details">
                    <p>{step.summary}</p>
                    <div><span>INPUT</span><b>{step.input}</b></div>
                    <div><span>PROCESSING</span><b>{step.processing}</b></div>
                    <div><span>OUTPUT</span><b>{step.output}</b></div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

function SensorHealth() {
  const { apiOnline, runAction } = useSystem();
  const { telemetry, sensorHealth, isStale, failedChannels, reportingChannelsCount, totalChannelsCount, refresh } = useTelemetry();
  const { arduinoState, raspberryPiState, cameraState } = useRobotStatus();
  const [checking, setChecking] = useState(false);

  const handleSelfCheck = async () => {
    setChecking(true);
    await runAction('Sensor health check', refresh);
    setChecking(false);
  };

  const channels: Array<{ key: string; apiKey: keyof NonNullable<TelemetryRecord['sensors']>; label: string; unit: string }> = [
    { key: 'flame_left', apiKey: 'flameLeft', label: 'Flame IR · Left', unit: 'raw' },
    { key: 'flame_center', apiKey: 'flameCenter', label: 'Flame IR · Centre', unit: 'raw' },
    { key: 'flame_right', apiKey: 'flameRight', label: 'Flame IR · Right', unit: 'raw' },
    { key: 'mq2', apiKey: 'mq2', label: 'MQ-2 · Gas / smoke', unit: 'raw' },
    { key: 'dht_temperature', apiKey: 'dhtTemperature', label: 'DHT11 · Ambient temp', unit: '°C' },
    { key: 'humidity', apiKey: 'humidity', label: 'DHT11 · Humidity', unit: '% RH' },
    { key: 'ds18b20', apiKey: 'ds18b20', label: 'DS18B20 · Probe temp', unit: '°C' },
    { key: 'ultrasonic_distance_cm', apiKey: 'ultrasonicDistanceCm', label: 'Ultrasonic · Distance', unit: 'cm' },
    { key: 'water_tank_level_percent', apiKey: 'waterTankLevelPercent', label: 'Water tank level', unit: '%' },
    { key: 'float_switch_state', apiKey: 'floatSwitchState', label: 'Float switch', unit: 'bool' },
    { key: 'battery_voltage', apiKey: 'batteryVoltage', label: 'Battery voltage', unit: 'V' },
  ];

  return (
    <>
      <PageHeading
        eyebrow={`SENSOR HEALTH · ${telemetry?.dataOrigin ?? 'UNKNOWN'}`}
        title="Sensor health"
        description="Per-channel reporting states, heartbeats, and connectivity."
        right={
          <button className="button-secondary compact" onClick={() => void handleSelfCheck()} disabled={checking}>
            <RotateCcw size={14} /> {checking ? 'Refreshing…' : 'Refresh sensor health'}
          </button>
        }
      />

      <div className="health-summary-grid">
        <div className="health-summary-card">
          <span>CHANNELS REPORTING</span>
          <strong>{reportingChannelsCount} <small>/ {totalChannelsCount}</small></strong>
          <DataQualityBadge dataOrigin={sensorHealth?.dataOrigin ?? telemetry?.dataOrigin} isStale={isStale} apiOnline={apiOnline} />
        </div>
        <div className="health-summary-card">
          <span>FAILED / UNAVAILABLE</span>
          <strong className={failedChannels.length ? 'text-amber' : ''}>{failedChannels.length}</strong>
          <span>{failedChannels.length ? failedChannels.join(', ') : 'All channels reporting'}</span>
        </div>
        <div className="health-summary-card">
          <span>STALENESS</span>
          <strong className={isStale ? 'text-amber' : ''}>{isStale ? 'STALE' : 'FRESH'}</strong>
          <span>{sensorHealth?.note ?? 'Awaiting sample'}</span>
        </div>
        <div className="health-summary-card">
          <span>LAST SAMPLE</span>
          <strong className="compact-value">{formatTime(sensorHealth?.lastSampleAt ?? telemetry?.receivedAt)}</strong>
          <span>{formatDateTime(sensorHealth?.lastSampleAt ?? telemetry?.receivedAt)}</span>
        </div>
      </div>

      <section className="panel sensor-health-panel">
        <PanelTitle
          title="Sensor channel matrix"
          subtitle="Live values, channel states, and individual sensor heartbeats"
          action={<DataQualityBadge dataOrigin={telemetry?.dataOrigin} isStale={isStale} apiOnline={apiOnline} />}
        />
        <div className="sensor-matrix">
          <div className="matrix-head">
            <span>SENSOR / CHANNEL</span><span>VALUE</span><span>STATE</span><span>ORIGIN</span><span>HEARTBEAT</span>
          </div>
          {channels.map((ch) => {
            const val = telemetry?.sensors[ch.apiKey];
            const state = sensorHealth?.channelStates?.[ch.key] ?? telemetry?.sensorHealth?.[ch.key] ?? 'unknown';
            const hb = sensorHealth?.sensorHeartbeats?.[ch.key] ?? telemetry?.sensorHeartbeats?.[ch.key];
            const tone: BadgeTone = state === 'reporting' || state === 'reported' ? 'green' : state === 'failed' || state === 'unavailable' ? 'red' : 'neutral';
            return (
              <div className="matrix-row" key={ch.key}>
                <div className="matrix-name">
                  <div className={`sensor-symbol ${tone === 'red' ? 'red' : 'cyan'}`}><Activity size={15} /></div>
                  <span><b>{ch.label}</b><small>{ch.key}</small></span>
                </div>
                <strong>{val === null || val === undefined ? '—' : String(val)} <small>{ch.unit}</small></strong>
                <Badge tone={tone}>{state.toUpperCase()}</Badge>
                <span>{telemetry?.dataOrigin ?? '—'}</span>
                <time>{formatTime(hb)}</time>
              </div>
            );
          })}
        </div>
      </section>

      <div className="health-bottom-grid">
        <section className="panel">
          <PanelTitle title="Connection overview" subtitle="Embedded acquisition chain" />
          <div className="hardware-chain">
            <div><Cpu size={17} /><span><b>Arduino UNO R4 WiFi</b><small>Sensor acquisition bridge</small></span><Badge tone={arduinoState.includes('DISCONNECTED') ? 'red' : 'blue'}>{arduinoState}</Badge></div>
            <i />
            <div><Camera size={17} /><span><b>Camera / YOLO CV</b><small>Vision inference stream</small></span><Badge tone={cameraState.includes('DISCONNECTED') ? 'red' : 'blue'}>{cameraState}</Badge></div>
            <i />
            <div><Bot size={17} /><span><b>Raspberry Pi 4</b><small>Onboard compute</small></span><Badge tone="blue">{raspberryPiState}</Badge></div>
          </div>
        </section>
      </div>
    </>
  );
}

function MissionControl({ onDialog }: { onDialog: (dialog: 'estop' | 'mission') => void }) {
  const { systemStatus, writeToken, setWriteToken, notify } = useSystem();
  const { telemetry } = useTelemetry();
  const { position, movementState, robotSafety, apiOnline } = useRobotStatus();
  const {
    missions,
    simulationStatus,
    busy,
    startSimulation,
    stopSimulation,
    pauseSimulation,
    resumeSimulation,
    resetSimulation,
    changeScenario,
    configureSimulation,
    createDraftMission,
  } = useMission();

  const [missionName, setMissionName] = useState('');
  const [missionType, setMissionType] = useState<'reconnaissance' | 'inspection' | 'operator_defined'>('reconnaissance');
  const [missionNotes, setMissionNotes] = useState('');
  const [tokenDraft, setTokenDraft] = useState(writeToken);

  const mode = systemStatus?.mode ?? 'simulation';
  const simEnabled = simulationStatus?.enabled ?? false;
  const simRunning = simulationStatus?.running ?? false;
  const simState = simulationStatus?.state ?? (simRunning ? 'RUNNING' : 'STOPPED');
  const simPaused = simState === 'PAUSED';
  const activeScenario = simulationStatus?.scenario ?? 'NORMAL';

  const handleDraftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!missionName.trim()) {
      notify('Enter a mission name first.', 'error');
      return;
    }
    const created = await createDraftMission({
      name: missionName.trim(),
      missionType,
      notes: missionNotes.trim() || undefined,
    });
    if (created) {
      setMissionName('');
      setMissionNotes('');
    }
  };

  return (
    <>
      <PageHeading
        eyebrow={`ROBOT OPERATIONS · ${mode.toUpperCase()} MODE`}
        title="Mission control"
        description="Control the FastAPI simulation engine, inspect robot state, and record mission drafts."
        right={<Badge tone={robotSafety?.physicalCommandsEnabled ? 'amber' : 'blue'}>PHYSICAL ACTUATORS DISABLED</Badge>}
      />

      <div className="mission-warning">
        <AlertOctagon size={17} />
        <span>
          <b>Safety lockout active:</b> {robotSafety?.note ?? 'Physical actuator commands are disabled in the backend.'}
        </span>
      </div>

      <div className="mission-layout">
        <div className="mission-primary">
          <section className="panel robot-state-panel">
            <PanelTitle
              title="Simulation engine controls"
              subtitle={simEnabled ? `Scenario: ${activeScenario} · Tick ${simulationStatus?.tick ?? 0}` : 'Simulation controls are disabled in hardware mode'}
              action={<Badge tone={simState === 'RUNNING' ? 'green' : simState === 'PAUSED' ? 'amber' : simState === 'ERROR' ? 'red' : 'neutral'}>{simState}</Badge>}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', padding: '0 16px 12px', alignItems: 'center' }}>
              <button className="button-primary compact" disabled={busy || !simEnabled || simRunning || simPaused} onClick={() => void startSimulation()}>
                <Play size={14} /> Start
              </button>
              {simPaused ? (
                <button className="button-primary compact" disabled={busy || !simEnabled} onClick={() => void resumeSimulation()}>
                  <Play size={14} /> Resume
                </button>
              ) : (
                <button className="button-secondary compact" disabled={busy || !simEnabled || !simRunning} onClick={() => void pauseSimulation()}>
                  <Pause size={14} /> Pause
                </button>
              )}
              <button className="button-secondary compact" disabled={busy || !simEnabled || (!simRunning && !simPaused)} onClick={() => void stopSimulation()}>
                Stop
              </button>
              <button className="button-secondary compact" disabled={busy || !simEnabled} onClick={() => void resetSimulation()}>
                <RotateCcw size={14} /> Reset
              </button>
              <select
                aria-label="Simulation scenario"
                value={activeScenario}
                disabled={busy || !simEnabled}
                onChange={(e) => void changeScenario(e.target.value as ScenarioName)}
                style={{ padding: '6px 10px', background: '#0e1419', border: '1px solid #29363e', color: '#e9edef', fontSize: '12px' }}
              >
                {ALL_SCENARIOS.map((sc) => (
                  <option key={sc} value={sc}>{sc}</option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', padding: '0 16px 14px', alignItems: 'center' }}>
              <button
                className="button-secondary compact"
                disabled={busy || !simEnabled}
                onClick={() => void configureSimulation({ cameraDisconnected: true })}
              >
                Disconnect camera
              </button>
              <button
                className="button-secondary compact"
                disabled={busy || !simEnabled}
                onClick={() => void configureSimulation({ sensorFailures: ['flame_right'] })}
              >
                Trigger sensor failure
              </button>
              <button
                className="button-secondary compact"
                disabled={busy || !simEnabled}
                onClick={() => void configureSimulation({ arduinoDisconnected: true })}
              >
                Disconnect Arduino
              </button>
              <button
                className="button-secondary compact"
                disabled={busy || !simEnabled}
                onClick={() => void configureSimulation({ cameraDisconnected: false, arduinoDisconnected: false, sensorFailures: [] })}
              >
                Clear fault overrides
              </button>
              {!writeToken && (
                <div style={{ display: 'flex', gap: '6px', marginLeft: 'auto', alignItems: 'center' }}>
                  <input
                    type="password"
                    value={tokenDraft}
                    onChange={(e) => setTokenDraft(e.target.value)}
                    placeholder="Write token"
                    style={{ padding: '5px 8px', background: '#0e1419', border: '1px solid #29363e', color: '#e9edef', fontSize: '12px', width: '140px' }}
                  />
                  <button
                    className="button-secondary compact"
                    onClick={() => { setWriteToken(tokenDraft.trim()); notify('Session write token updated.', 'success'); }}
                  >
                    Set token
                  </button>
                </div>
              )}
            </div>
          </section>

          <section className="panel robot-state-panel">
            <PanelTitle
              title="Robot state"
              subtitle={telemetry ? `Origin: ${telemetry.dataOrigin}` : 'Awaiting telemetry'}
              action={<Badge tone={activeScenario === 'EMERGENCY_STOP' ? 'red' : 'blue'}>{telemetry?.missionPhase ?? simulationStatus?.missionPhase ?? 'IDLE'}</Badge>}
            />
            <div className="robot-state-grid">
              <div><span>MOVEMENT</span><b>{movementState ?? 'STATIONARY'}</b></div>
              <div><span>POSITION</span><b>{position ? `X:${position.xM}m Y:${position.yM}m` : '—'}</b></div>
              <div><span>HEADING</span><b>{position ? `${position.headingDegrees}°` : '—'}</b></div>
              <div><span>BATTERY</span><b>{telemetry?.sensors.batteryVoltage != null ? `${formatNum(telemetry.sensors.batteryVoltage, 2)} V` : '—'}</b></div>
              <div><span>WATER TANK</span><b>{telemetry?.sensors.waterTankLevelPercent != null ? `${formatNum(telemetry.sensors.waterTankLevelPercent, 1)}%` : '—'}</b></div>
              <div><span>API LINK</span><b className={apiOnline ? 'text-green' : 'text-amber'}>{apiOnline ? 'Connected' : 'Offline'}</b></div>
            </div>
          </section>

          <section className="panel movement-panel">
            <PanelTitle title="Movement controls" subtitle="Physical movement disabled by backend safety policy" />
            <div className="movement-layout">
              <div className="dpad">
                <button aria-label="Move forward (disabled)" disabled><ArrowUp size={19} /></button>
                <button aria-label="Turn left (disabled)" disabled><ArrowLeft size={19} /></button>
                <div className="dpad-center"><Bot size={18} /></div>
                <button aria-label="Turn right (disabled)" disabled><ArrowRight size={19} /></button>
                <button aria-label="Move backward (disabled)" disabled><ArrowDown size={19} /></button>
              </div>
              <div className="movement-readout">
                <span className="eyebrow">COMMAND STATE</span>
                <strong>PHYSICAL INPUT LOCKED</strong>
                <p>No physical motor commands are implemented. Use the Simulation Engine Controls above to test movement scenarios.</p>
                <span className="control-locked"><LifeBuoy size={14} /> ACTUATORS DISABLED</span>
              </div>
            </div>
          </section>
        </div>

        <aside className="mission-aside">
          <section className="panel mission-progress-panel">
            <PanelTitle title="Mission drafts" subtitle={`${missions.length} persisted draft(s)`} action={<Badge tone="blue">DRAFTS ONLY</Badge>} />
            <form onSubmit={(e) => void handleDraftSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '0 14px 12px' }}>
              <input
                value={missionName}
                onChange={(e) => setMissionName(e.target.value)}
                placeholder="New mission draft name"
                style={{ padding: '7px 10px', background: '#0e1419', border: '1px solid #29363e', color: '#e9edef', fontSize: '12px' }}
              />
              <select
                value={missionType}
                onChange={(e) => setMissionType(e.target.value as 'reconnaissance' | 'inspection' | 'operator_defined')}
                style={{ padding: '7px 10px', background: '#0e1419', border: '1px solid #29363e', color: '#e9edef', fontSize: '12px' }}
              >
                <option value="reconnaissance">Reconnaissance</option>
                <option value="inspection">Inspection</option>
                <option value="operator_defined">Operator defined</option>
              </select>
              <input
                value={missionNotes}
                onChange={(e) => setMissionNotes(e.target.value)}
                placeholder="Notes (optional)"
                style={{ padding: '7px 10px', background: '#0e1419', border: '1px solid #29363e', color: '#e9edef', fontSize: '12px' }}
              />
              <button className="button-secondary full-width" type="submit" disabled={busy}>
                <Plus size={14} /> Save mission draft
              </button>
            </form>
            <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {missions.slice(0, 4).map((m) => (
                <div key={m.missionId} style={{ padding: '8px', border: '1px solid #243038', fontSize: '12px' }}>
                  <b>{m.name}</b>
                  <div style={{ color: '#8a969e', fontSize: '11px' }}>{m.missionType} · {m.status.toUpperCase()} · {formatTime(m.createdAt)}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="emergency-card">
            <div className="emergency-heading"><Siren size={18} /><span>EMERGENCY CONTROL</span></div>
            <p>Triggers the simulated EMERGENCY_STOP scenario in simulation mode. No physical stop is sent.</p>
            <button
              className="button-danger estop-button"
              disabled={!simEnabled || busy}
              onClick={() => onDialog('estop')}
            >
              <AlertOctagon size={16} /> TRIGGER SIMULATED E-STOP
            </button>
            <small>Physical emergency-stop endpoint: not implemented</small>
          </section>
        </aside>
      </div>

      <div className="mission-footer-actions">
        <span><Info size={14} /> Physical actuators remain disabled in all modes.</span>
        <button
          className={simRunning ? 'button-secondary compact' : 'button-primary compact'}
          disabled={!simEnabled || busy}
          onClick={() => onDialog('mission')}
        >
          {simRunning ? <Pause size={14} /> : <Play size={14} />}
          {simRunning ? 'Stop simulation' : 'Start simulation'}
        </button>
      </div>
    </>
  );
}

function IncidentHistory() {
  const { incidents, writeToken, refreshIncidents, runAction, notify } = useSystem();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('fire');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const filtered = useMemo(
    () => (filterCategory === 'all' ? incidents : incidents.filter((i) => i.category === filterCategory)),
    [incidents, filterCategory],
  );
  const selected = filtered.find((i) => i.incidentId === selectedId) ?? filtered[0] ?? null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!writeToken.trim()) {
      notify('Enter the API write token in Settings before recording an incident.', 'error');
      return;
    }
    if (!title.trim()) {
      notify('Enter an incident title.', 'error');
      return;
    }
    setSubmitting(true);
    await runAction('Incident creation', async () => {
      const created = await pyrotechApi.createIncident(
        { category, title: title.trim(), description: description.trim() || undefined },
        writeToken.trim(),
      );
      setTitle('');
      setDescription('');
      await refreshIncidents();
      setSelectedId(created.incidentId);
    });
    setSubmitting(false);
  };

  return (
    <>
      <PageHeading
        eyebrow="INCIDENT REGISTER · FASTAPI PERSISTED"
        title="Incident history"
        description="Operator-reported incidents persisted in SQLite and synced via WebSocket."
        right={
          <button className="button-secondary compact" onClick={() => setShowFilters((v) => !v)}>
            <SlidersHorizontal size={14} /> Filters <ChevronDown size={13} />
          </button>
        }
      />

      {showFilters && (
        <div style={{ marginBottom: '12px', display: 'flex', gap: '10px', alignItems: 'center' }}>
          <span className="eyebrow">CATEGORY</span>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            style={{ padding: '6px 10px', background: '#0e1419', border: '1px solid #29363e', color: '#e9edef', fontSize: '12px' }}
          >
            <option value="all">All categories</option>
            <option value="fire">Fire</option>
            <option value="smoke">Smoke</option>
            <option value="gas_leak">Gas leak</option>
            <option value="sensor_review">Sensor review</option>
            <option value="other">Other</option>
          </select>
        </div>
      )}

      <div className="incident-layout">
        <section className="panel incident-table-panel">
          <PanelTitle title="Recorded events" subtitle={`${filtered.length} persisted record(s) · newest first`} />
          <div className="incident-table">
            <div className="incident-head"><span>INCIDENT</span><span>TITLE / TIME</span><span>CATEGORY</span><span>ORIGIN</span><span /></div>
            {filtered.length ? filtered.map((inc) => (
              <button
                className={`incident-row ${selected?.incidentId === inc.incidentId ? 'selected' : ''}`}
                key={inc.incidentId}
                onClick={() => setSelectedId(inc.incidentId)}
              >
                <span className="incident-id">{inc.incidentId.slice(0, 8)}<small>{inc.deviceId ?? 'OPERATOR'}</small></span>
                <span className="incident-event"><b>{inc.title}</b><small>{formatDateTime(inc.occurredAt)}</small></span>
                <span>{inc.category}</span>
                <span><Badge tone="blue">{inc.dataOrigin}</Badge></span>
                <ChevronRight size={15} />
              </button>
            )) : (
              <div style={{ padding: '18px', color: '#8a969e', fontSize: '13px' }}>No incidents recorded yet.</div>
            )}
          </div>

          <form onSubmit={(e) => void handleCreate(e)} style={{ padding: '14px', borderTop: '1px solid #202a32', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Record new incident title"
              style={{ flex: '1 1 200px', padding: '7px 10px', background: '#0e1419', border: '1px solid #29363e', color: '#e9edef', fontSize: '12px' }}
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              style={{ padding: '7px 10px', background: '#0e1419', border: '1px solid #29363e', color: '#e9edef', fontSize: '12px' }}
            >
              <option value="fire">Fire</option>
              <option value="smoke">Smoke</option>
              <option value="gas_leak">Gas leak</option>
              <option value="sensor_review">Sensor review</option>
              <option value="other">Other</option>
            </select>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description (optional)"
              style={{ flex: '1 1 200px', padding: '7px 10px', background: '#0e1419', border: '1px solid #29363e', color: '#e9edef', fontSize: '12px' }}
            />
            <button className="button-primary compact" type="submit" disabled={submitting}>
              <Plus size={14} /> {submitting ? 'Saving…' : 'Record incident'}
            </button>
          </form>
        </section>

        <aside className="panel incident-detail">
          {selected ? (
            <>
              <div className="incident-detail-top"><span className="eyebrow">INCIDENT DETAIL</span><Badge tone="blue">{selected.dataOrigin}</Badge></div>
              <h2>{selected.title}</h2>
              <div className="incident-detail-meta">
                <span><Clock3 size={13} /> {formatDateTime(selected.occurredAt)}</span>
                <span><Crosshair size={13} /> {selected.category}</span>
              </div>
              <p className="incident-summary">{selected.description || 'No description provided.'}</p>
              <div className="detail-section">
                <div className="eyebrow">METADATA</div>
                <div className="incident-decision">
                  <span>Incident ID</span><b>{selected.incidentId}</b>
                  <span>Recorded at</span><b>{formatDateTime(selected.recordedAt)}</b>
                  <span>Coordinates</span><b>{selected.latitude != null && selected.longitude != null ? `${selected.latitude}, ${selected.longitude}` : 'Not specified'}</b>
                </div>
              </div>
            </>
          ) : (
            <div style={{ padding: '20px', color: '#8a969e' }}>Select an incident to inspect its details.</div>
          )}
        </aside>
      </div>
    </>
  );
}

export default App;
