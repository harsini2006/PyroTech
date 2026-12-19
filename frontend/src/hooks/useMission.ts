import { useCallback, useState } from 'react';
import { useSystem } from '../context/SystemContext';
import { pyrotechApi, type ScenarioName } from '../services/api';

export function useMission() {
  const {
    missions,
    missionExecutionEnabled,
    simulationStatus,
    scenarios,
    writeToken,
    runAction,
    refreshMissions,
    notify,
  } = useSystem();

  const [busy, setBusy] = useState(false);

  const requireToken = useCallback(() => {
    if (!writeToken.trim()) {
      notify('Enter the API write token in Settings or Simulation Controls to authorize write requests.', 'error');
      return null;
    }
    return writeToken.trim();
  }, [writeToken, notify]);

  const startSimulation = useCallback(
    async (scenario?: ScenarioName) => {
      const token = requireToken();
      if (!token) return null;
      setBusy(true);
      try {
        return await runAction('Simulation start', () => pyrotechApi.startSimulation(token, scenario));
      } finally {
        setBusy(false);
      }
    },
    [requireToken, runAction],
  );

  const stopSimulation = useCallback(async () => {
    const token = requireToken();
    if (!token) return null;
    setBusy(true);
    try {
      return await runAction('Simulation stop', () => pyrotechApi.stopSimulation(token));
    } finally {
      setBusy(false);
    }
  }, [requireToken, runAction]);

  const pauseSimulation = useCallback(async () => {
    const token = requireToken();
    if (!token) return null;
    setBusy(true);
    try {
      return await runAction('Simulation pause', () => pyrotechApi.pauseSimulation(token));
    } finally {
      setBusy(false);
    }
  }, [requireToken, runAction]);

  const resumeSimulation = useCallback(async () => {
    const token = requireToken();
    if (!token) return null;
    setBusy(true);
    try {
      return await runAction('Simulation resume', () => pyrotechApi.resumeSimulation(token));
    } finally {
      setBusy(false);
    }
  }, [requireToken, runAction]);

  const resetSimulation = useCallback(async () => {
    const token = requireToken();
    if (!token) return null;
    setBusy(true);
    try {
      return await runAction('Simulation reset', () => pyrotechApi.resetSimulation(token));
    } finally {
      setBusy(false);
    }
  }, [requireToken, runAction]);

  const changeScenario = useCallback(
    async (scenario: ScenarioName) => {
      const token = requireToken();
      if (!token) return null;
      setBusy(true);
      try {
        return await runAction(`Scenario switch (${scenario})`, () => pyrotechApi.changeScenario(scenario, token));
      } finally {
        setBusy(false);
      }
    },
    [requireToken, runAction],
  );

  const configureSimulation = useCallback(
    async (config: {
      sensorOverrides?: Record<string, number | boolean>;
      sensorFailures?: string[];
      cameraDisconnected?: boolean;
      arduinoDisconnected?: boolean;
      tickIntervalSeconds?: number;
    }) => {
      const token = requireToken();
      if (!token) return null;
      setBusy(true);
      try {
        return await runAction('Simulation configuration', () => pyrotechApi.configureSimulation(config, token));
      } finally {
        setBusy(false);
      }
    },
    [requireToken, runAction],
  );

  const createDraftMission = useCallback(
    async (payload: { name: string; missionType?: string; operator?: string; notes?: string }) => {
      const token = requireToken();
      if (!token) return null;
      setBusy(true);
      try {
        const created = await runAction('Mission draft creation', () => pyrotechApi.createMissionDraft(payload, token));
        if (created) await refreshMissions();
        return created;
      } finally {
        setBusy(false);
      }
    },
    [requireToken, runAction, refreshMissions],
  );

  return {
    missions,
    missionExecutionEnabled,
    simulationStatus,
    scenarios,
    busy,
    startSimulation,
    stopSimulation,
    pauseSimulation,
    resumeSimulation,
    resetSimulation,
    changeScenario,
    configureSimulation,
    createDraftMission,
    refreshMissions,
  };
}
