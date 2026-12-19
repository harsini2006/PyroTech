import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'amber' | 'red' | 'green' | 'blue';

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: BadgeTone }) {
  return (
    <span className={`badge badge-${tone}`}>
      <span className="badge-dot" />
      {children}
    </span>
  );
}

interface DataQualityBadgeProps {
  dataOrigin?: string | null;
  isStale?: boolean;
  apiOnline?: boolean;
}

export function DataQualityBadge({ dataOrigin, isStale = false, apiOnline = true }: DataQualityBadgeProps) {
  if (!apiOnline) {
    return <Badge tone="red">API OFFLINE</Badge>;
  }
  if (!dataOrigin) {
    return <Badge tone="neutral">NO TELEMETRY</Badge>;
  }
  if (isStale) {
    return (
      <Badge tone="red">
        {dataOrigin === 'SIMULATED' ? 'SIMULATED · STALE' : 'HARDWARE · STALE'}
      </Badge>
    );
  }
  if (dataOrigin === 'SIMULATED') {
    return <Badge tone="amber">SIMULATED</Badge>;
  }
  if (dataOrigin === 'HARDWARE_REPORTED') {
    return <Badge tone="green">HARDWARE LIVE</Badge>;
  }
  return <Badge tone="blue">{dataOrigin}</Badge>;
}
