import { useMemo } from 'react';
import { useSystem } from '../context/SystemContext';

export function useTelemetry() {
  const {
    loading,
    latestTelemetry,
    telemetryHistory,
    telemetryMessage,
    isTelemetryStale,
    sensorHealth,
    fireAssessment,
    refreshAll,
  } = useSystem();

  const isSimulated = latestTelemetry?.dataOrigin === 'SIMULATED';
  const isHardware = latestTelemetry?.dataOrigin === 'HARDWARE_REPORTED';

  const failedChannels = useMemo(() => {
    const states = latestTelemetry?.sensorHealth ?? sensorHealth?.channelStates ?? {};
    return Object.entries(states)
      .filter(([, state]) => state === 'failed' || state === 'unavailable')
      .map(([channel]) => channel);
  }, [latestTelemetry, sensorHealth]);

  const reportingChannelsCount = useMemo(() => {
    const states = latestTelemetry?.sensorHealth ?? sensorHealth?.channelStates ?? {};
    const entries = Object.values(states);
    if (!entries.length) {
      return sensorHealth?.channelsReceived.length ?? 0;
    }
    return entries.filter((state) => state === 'reporting' || state === 'reported').length;
  }, [latestTelemetry, sensorHealth]);

  const totalChannelsCount = useMemo(() => {
    const states = latestTelemetry?.sensorHealth ?? sensorHealth?.channelStates ?? {};
    const count = Object.keys(states).length;
    return count > 0 ? count : 11;
  }, [latestTelemetry, sensorHealth]);

  return {
    loading,
    telemetry: latestTelemetry,
    history: telemetryHistory,
    message: telemetryMessage,
    isStale: isTelemetryStale,
    isSimulated,
    isHardware,
    sensorHealth,
    fireAssessment,
    failedChannels,
    reportingChannelsCount,
    totalChannelsCount,
    refresh: refreshAll,
  };
}
