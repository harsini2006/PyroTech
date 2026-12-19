import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  Activity, Bot, Camera, Check, Cpu, Crosshair, Info, KeyRound, RotateCcw,
  Settings as SettingsIcon, ShieldCheck, Wifi, Wind,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Badge, DataQualityBadge, type BadgeTone } from '../components/DataQualityBadge';
import { useSystem } from '../context/SystemContext';
import { useRobotStatus } from '../hooks/useRobotStatus';

function PageHeading({ eyebrow, title, description, right }: { eyebrow: string; title: string; description: string; right?: ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{right && <div className="heading-actions">{right}</div>}</div>;
}

function PanelTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return <div className="panel-title-row"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div></div>;
}

function DiagnosticRow({ icon: Icon, title, sub, status, tone }: { icon: LucideIcon; title: string; sub: string; status: string; tone: BadgeTone }) {
  return <div className="diagnostic-row"><div className="diagnostic-device-icon"><Icon size={16} /></div><div className="diagnostic-device-copy"><b>{title}</b><span>{sub}</span></div><Badge tone={tone}>{status.toUpperCase()}</Badge></div>;
}

function componentTone(state: string): BadgeTone {
  const s = state.toLowerCase();
  if (s.includes('connected') || s.includes('available') || s === 'ready') return 'green';
  if (s.includes('disconnected') || s.includes('error') || s.includes('unavailable')) return 'red';
  if (s.includes('disabled')) return 'neutral';
  return 'amber';
}

export function Diagnostics() {
  const { loading, activity, runAction, refreshAll } = useSystem();
  const {
    apiOnline,
    apiError,
    wsState,
    mode,
    raspberryPiState,
    arduinoState,
    cameraState,
    componentStates,
    robotSafety,
    diagnostics,
    refreshDiagnostics,
  } = useRobotStatus();
  const [running, setRunning] = useState(false);

  const handleRunDiagnostic = async () => {
    setRunning(true);
    await runAction('System diagnostics check', async () => {
      await Promise.all([refreshDiagnostics(), refreshAll()]);
    });
    setRunning(false);
  };

  const dbAvailable = diagnostics?.database?.available ?? false;
  const motorsState = componentStates.motors ?? (mode === 'simulation' ? 'SIMULATED_DISABLED' : 'unknown');
  const pumpState = componentStates.pump ?? (mode === 'simulation' ? 'SIMULATED_DISABLED' : 'unknown');

  return (
    <>
      <PageHeading
        eyebrow={`SYSTEM DIAGNOSTICS · ${mode.toUpperCase()} MODE`}
        title="System diagnostics"
        description="Live backend readiness, database health, hardware adapters and safety interlocks."
        right={
          <button className="button-secondary compact" onClick={() => void handleRunDiagnostic()} disabled={running}>
            <RotateCcw size={14} /> {running ? 'Checking…' : 'Run diagnostic'}
          </button>
        }
      />

      {loading && <div className="map-message map-notice">Loading diagnostics from FastAPI backend…</div>}
      {apiError && <div className="map-message map-error" role="alert">{apiError}</div>}

      <div className="diagnostic-status">
        <div className="diagnostic-status-icon"><Activity size={19} /></div>
        <div>
          <span className="eyebrow">SYSTEM CONDITION</span>
          <strong>{apiOnline ? `Backend online (${mode} mode)` : 'Backend unreachable'}</strong>
          <small>
            {diagnostics?.checked_at
              ? `Last checked ${new Date(diagnostics.checked_at).toLocaleString()} · WebSocket: ${wsState}`
              : 'Waiting for initial diagnostics response.'}
          </small>
        </div>
        <DataQualityBadge dataOrigin={mode === 'simulation' ? 'SIMULATED' : 'HARDWARE_REPORTED'} apiOnline={apiOnline} />
      </div>

      <div className="diagnostic-grid">
        <section className="panel component-panel">
          <PanelTitle title="Compute & control" subtitle="Reported & simulated component states" />
          <DiagnosticRow icon={Cpu} title="Raspberry Pi 4 · 8 GB" sub="YOLO vision processing" status={raspberryPiState} tone={componentTone(raspberryPiState)} />
          <DiagnosticRow icon={Camera} title="Pi Camera / USB camera" sub="Video source" status={cameraState} tone={componentTone(cameraState)} />
          <DiagnosticRow icon={Wifi} title="Arduino UNO R4 WiFi" sub="Sensor acquisition + embedded control" status={arduinoState} tone={componentTone(arduinoState)} />
          <DiagnosticRow icon={Bot} title="Motor controller" sub="Autonomous navigation" status={motorsState} tone={componentTone(motorsState)} />
          <DiagnosticRow icon={Wind} title="Water pump + spray nozzle" sub="Actuator output" status={pumpState} tone={componentTone(pumpState)} />
        </section>

        <section className="panel service-panel">
          <PanelTitle title="Software services" subtitle="FastAPI backend & WebSocket stream" />
          <DiagnosticRow icon={Activity} title="FastAPI Telemetry API" sub="/api/system/health" status={apiOnline ? 'Operational' : 'Offline'} tone={apiOnline ? 'green' : 'red'} />
          <DiagnosticRow icon={Wifi} title="WebSocket Event Stream" sub={mode === 'simulation' ? '/ws/simulation' : '/ws/events'} status={wsState} tone={wsState === 'connected' ? 'green' : wsState === 'disconnected' ? 'red' : 'amber'} />
          <DiagnosticRow icon={Crosshair} title="SQLite Persistence" sub="Telemetry, missions, incidents" status={dbAvailable ? 'Available' : 'Unavailable'} tone={dbAvailable ? 'green' : 'red'} />
          <DiagnosticRow icon={ShieldCheck} title="Physical Command Lockout" sub={robotSafety?.note ?? 'Safety interlocks'} status={robotSafety?.physicalCommandsEnabled ? 'Enabled' : 'Disabled'} tone={robotSafety?.physicalCommandsEnabled ? 'amber' : 'green'} />

          <div className="system-log">
            <div className="system-log-heading">DIAGNOSTIC LOG <span>LIVE EVENTS</span></div>
            {activity.length ? activity.slice(0, 5).map((item) => (
              <div key={item.id}>
                <time>{item.time}</time>
                <span>{item.title} — {item.detail}</span>
                <b className={`text-${item.tone === 'muted' ? 'blue' : item.tone}`}>{item.tone.toUpperCase()}</b>
              </div>
            )) : (
              <div><time>--:--:--</time><span>No live events captured yet.</span><b className="text-blue">IDLE</b></div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

function SettingRow({ title, detail, checked, onChange }: { title: string; detail: string; checked: boolean; onChange: () => void }) {
  return <div className="setting-row"><span><b>{title}</b><small>{detail}</small></span><button className={`toggle ${checked ? 'is-on' : ''}`} role="switch" aria-checked={checked} aria-label={title} onClick={onChange}><i /></button></div>;
}

export function SettingsPage() {
  const {
    apiOnline,
    systemStatus,
    robotStatus,
    writeToken,
    setWriteToken,
    preferences,
    updatePreferences,
    notify,
    runAction,
    refreshAll,
  } = useSystem();
  const [tokenInput, setTokenInput] = useState(writeToken);

  const handleSave = () => {
    setWriteToken(tokenInput.trim());
    notify('Operator preferences and session API token saved.', 'success');
  };

  const handleRefresh = async () => {
    await runAction('Backend configuration sync', refreshAll);
  };

  return (
    <>
      <PageHeading
        eyebrow="OPERATOR PREFERENCES & AUTHENTICATION"
        title="Settings"
        description="Session preferences and FastAPI write token configuration."
        right={
          <button className="button-primary compact" onClick={handleSave}>
            <Check size={14} /> Save preferences
          </button>
        }
      />
      <div className="settings-layout">
        <section className="panel settings-panel">
          <PanelTitle title="Monitoring preferences" subtitle="Persisted for the current browser session" />
          <SettingRow
            title="Audible operator alerts"
            detail="Play an alert tone for critical interface events."
            checked={preferences.audibleAlerts}
            onChange={() => updatePreferences({ audibleAlerts: !preferences.audibleAlerts })}
          />
          <SettingRow
            title="Fire-indicator notifications"
            detail="Show notifications when simulated or hardware fire indicators change."
            checked={preferences.fireNotifications}
            onChange={() => updatePreferences({ fireNotifications: !preferences.fireNotifications })}
          />
          <SettingRow
            title="Detection overlay"
            detail="Display YOLO bounding metadata in the camera view."
            checked={preferences.detectionOverlay}
            onChange={() => updatePreferences({ detectionOverlay: !preferences.detectionOverlay })}
          />
          <SettingRow
            title="Simulation stream banner"
            detail="Display the live simulation/data origin banner below the topbar."
            checked={preferences.showSimulationBanner}
            onChange={() => updatePreferences({ showSimulationBanner: !preferences.showSimulationBanner })}
          />
        </section>

        <section className="panel settings-panel">
          <PanelTitle title="Backend & authentication" subtitle="FastAPI integration settings" />
          <div className="setting-value-row">
            <span><b>Backend service</b><small>FastAPI REST & WebSocket endpoint</small></span>
            <strong className={apiOnline ? 'text-green' : 'text-red'}>{systemStatus?.service ?? (apiOnline ? 'pyrotech-fastapi' : 'OFFLINE')}</strong>
          </div>
          <div className="setting-value-row">
            <span><b>Operating mode</b><small>Configured via PYROTECH_MODE</small></span>
            <strong>{(systemStatus?.mode ?? 'simulation').toUpperCase()}</strong>
          </div>
          <div className="setting-value-row">
            <span><b>Hardware adapter</b><small>Active transport layer</small></span>
            <strong>{robotStatus?.adapter ?? 'unknown'}</strong>
          </div>
          <div className="setting-value-row">
            <span><b>API write token (X-API-Token)</b><small>Required for simulation controls, mission drafts, and incidents</small></span>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <KeyRound size={14} />
              <input
                type="password"
                autoComplete="off"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Enter PYROTECH_WRITE_TOKEN"
                style={{ padding: '6px 10px', background: '#0e1419', border: '1px solid #29363e', color: '#e9edef', fontSize: '12px' }}
              />
            </div>
          </div>
          <div className="setting-value-row">
            <span><b>Synchronize state</b><small>Re-fetch all REST endpoints from FastAPI</small></span>
            <button className="inline-link" onClick={() => void handleRefresh()}>Sync now</button>
          </div>
          <div className="settings-callout">
            <Info size={16} />
            <span>
              <b>Security note</b>
              <small>The write token is kept only in browser sessionStorage and sent via X-API-Token for authenticated backend mutations.</small>
            </span>
          </div>
        </section>
      </div>

      <section className="panel about-panel">
        <div className="about-logo">
          <div className="brand-mark"><SettingsIcon size={18} /></div>
          <div><b>PyroTECH Control Suite</b><span>Confidence-Aware Intelligent Fire Response Robot · FastAPI Integrated</span></div>
        </div>
        <div className="about-status">
          <DataQualityBadge dataOrigin={systemStatus?.mode === 'simulation' ? 'SIMULATED' : 'HARDWARE_REPORTED'} apiOnline={apiOnline} />
          <span>Physical actuators disabled in backend</span>
        </div>
      </section>
    </>
  );
}
