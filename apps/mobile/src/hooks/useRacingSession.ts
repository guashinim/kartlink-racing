import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SessionManager,
  SyncQueueManager,
  acknowledgePitMessage,
  createPitMessage,
  resolveTrackSessionConfig,
  type GpsSample,
  type PitMessage,
  type PitMessagePreset,
  type PitMessagePriority,
  type SessionSnapshot,
  type SyncQueueStats,
  type SyncTransport,
  type TrackConfiguration,
} from '@kartlink/core';
import { subscribeHighPrecisionGps, type GpsSubscription } from '../services/gps-service';
import { triggerLapCrossingHaptic, triggerPitMessageHaptic } from '../services/haptics-service';
import {
  SupabaseTelemetryBridge,
  hasMobileSupabaseConfig,
} from '../services/SupabaseTelemetryBridge';
import { DebugGpsSimulator } from '../simulator/debug-gps-simulator';
import { SqliteTelemetryStorageAdapter } from '../storage/sqlite-storage-adapter';
import type { GpsSignalStatus, SessionLaunchConfig } from '../types';

export interface UseRacingSessionResult {
  readonly trackConfig: TrackConfiguration;
  readonly snapshot: SessionSnapshot;
  readonly currentTimestampMs: number;
  readonly messages: readonly PitMessage[];
  readonly gpsStatus: GpsSignalStatus;
  readonly syncStats: SyncQueueStats;
  readonly currentSpeedMps: number;
  readonly maxLapSpeedMps: number;
  readonly handlePitStopAction: () => void;
  readonly handleAcknowledgeMessage: (messageId: string) => void;
  readonly injectTestPitMessage: (
    preset: PitMessagePreset,
    priority?: PitMessagePriority,
    customText?: string,
  ) => void;
}

/**
 * Transporte padrão offline-first da Fase 3 (mantém eventos enfileirados no SQLite quando em modo
 * standalone; na Fase 5 será conectado diretamente ao cliente Supabase Realtime).
 */
const STANDALONE_NOOP_TRANSPORT: SyncTransport = {
  async pushEvent() {
    throw new Error('Standalone offline mode: sync deferred until backend transport is enabled.');
  },
};

function makeClientEventId(prefix: string, sessionId: string, seq: number): string {
  return `${prefix}-${sessionId}-${seq}`;
}

/**
 * Hook principal da tela de corrida: conecta `SessionManager` e `SyncQueueManager` do `@kartlink/core`
 * ao receptor GPS real (`expo-location`) ou ao `DebugGpsSimulator`, persistência SQLite e hápticos.
 */
export function useRacingSession(launchConfig: SessionLaunchConfig): UseRacingSessionResult {
  const trackConfig = useMemo(
    () => resolveTrackSessionConfig(launchConfig.variant, launchConfig.direction),
    [launchConfig.variant, launchConfig.direction],
  );

  const sessionManagerRef = useRef<SessionManager | null>(null);
  const storageRef = useRef<SqliteTelemetryStorageAdapter | null>(null);
  const bridgeRef = useRef<SupabaseTelemetryBridge | null>(null);
  const syncQueueRef = useRef<SyncQueueManager | null>(null);
  const eventSeqRef = useRef(0);
  const lastSampleTimestampsRef = useRef<number[]>([]);
  const nextDriverToggleRef = useRef(false);

  const shouldUseSupabase =
    !launchConfig.isStandaloneOffline &&
    Boolean(launchConfig.pairingCode) &&
    hasMobileSupabaseConfig();

  if (sessionManagerRef.current === null) {
    const initialTimeMs = launchConfig.useSimulator ? 1_000 : Date.now();
    const manager = new SessionManager({
      sessionId: launchConfig.sessionId,
      mode: launchConfig.mode,
      track: trackConfig,
      initialDriver: launchConfig.primaryDriver,
      ...(launchConfig.pairingCode ? { pairingCode: launchConfig.pairingCode } : {}),
      ...(launchConfig.mode === 'ENDURANCE'
        ? {
            endurance: {
              targetStintDurationMs: launchConfig.targetStintMinutes * 60_000,
              totalRaceDurationMs: launchConfig.totalRaceMinutes * 60_000,
            },
          }
        : {}),
    });
    manager.start(initialTimeMs);
    sessionManagerRef.current = manager;
  }

  if (storageRef.current === null) {
    storageRef.current = new SqliteTelemetryStorageAdapter();
  }
  if (bridgeRef.current === null && shouldUseSupabase) {
    bridgeRef.current = new SupabaseTelemetryBridge();
  }
  if (syncQueueRef.current === null) {
    syncQueueRef.current = new SyncQueueManager({
      storage: storageRef.current,
      transport: bridgeRef.current ?? STANDALONE_NOOP_TRANSPORT,
    });
  }

  const [currentTimestampMs, setCurrentTimestampMs] = useState<number>(() =>
    launchConfig.useSimulator ? 1_000 : Date.now(),
  );
  const [snapshot, setSnapshot] = useState<SessionSnapshot>(() =>
    sessionManagerRef.current!.getSnapshot(launchConfig.useSimulator ? 1_000 : Date.now()),
  );
  const [messages, setMessages] = useState<readonly PitMessage[]>([]);
  const [currentSpeedMps, setCurrentSpeedMps] = useState(0);
  const [maxLapSpeedMps, setMaxLapSpeedMps] = useState(0);
  const [gpsStatus, setGpsStatus] = useState<GpsSignalStatus>({
    frequencyHz: launchConfig.useSimulator ? 2 : 0,
    accuracyMeters: launchConfig.useSimulator ? 1.4 : null,
    isSimulated: launchConfig.useSimulator,
    errorMessage: null,
  });
  const [syncStats, setSyncStats] = useState<SyncQueueStats>({
    total: 0,
    pending: 0,
    synced: 0,
    failed: 0,
  });

  const enqueueOfflineEvent = useCallback(
    async (
      type:
        | 'SESSION_STARTED'
        | 'STINT_STARTED'
        | 'STINT_ENDED'
        | 'SECTOR_SPLIT_RECORDED'
        | 'LAP_RECORDED'
        | 'PIT_MESSAGE_ACKED',
      payload: unknown,
      createdAtMs: number,
    ) => {
      const queue = syncQueueRef.current;
      if (!queue) return;
      eventSeqRef.current += 1;
      try {
        await queue.enqueue({
          eventId: makeClientEventId(type.toLowerCase(), launchConfig.sessionId, eventSeqRef.current),
          sessionId: launchConfig.sessionId,
          type,
          payload,
          createdAtMs,
        });
        const nextStats = await queue.getStats(launchConfig.sessionId);
        setSyncStats(nextStats);
      } catch {
        // Nunca interrompe a cronometragem ao vivo se o SQLite falhar em ambiente restrito
      }
    },
    [launchConfig.sessionId],
  );

  const processIncomingSample = useCallback(
    (sample: GpsSample) => {
      const manager = sessionManagerRef.current;
      if (!manager) return;

      const step = manager.processSample(sample);
      setCurrentTimestampMs(sample.timestampMs);
      setSnapshot(step.snapshot);

      // Atualiza frequência estimada do GPS (janela dos últimos 5 intervalos)
      const history = lastSampleTimestampsRef.current;
      history.push(sample.timestampMs);
      if (history.length > 6) {
        history.shift();
      }
      let estimatedHz = 0;
      if (history.length >= 2) {
        const spanMs = history[history.length - 1]! - history[0]!;
        if (spanMs > 0) {
          estimatedHz = ((history.length - 1) * 1_000) / spanMs;
        }
      }

      setGpsStatus((prev) => ({
        ...prev,
        frequencyHz: Math.round(estimatedHz * 10) / 10,
        accuracyMeters: sample.accuracyMeters ?? prev.accuracyMeters,
        errorMessage: null,
      }));

      const speedMps = sample.speedMps ?? 0;
      setCurrentSpeedMps(speedMps);

      let completedLapThisTick = false;
      for (const event of step.events) {
        if (event.type === 'SESSION_LAP_RECORDED') {
          completedLapThisTick = true;
          void triggerLapCrossingHaptic();
          void storageRef.current?.saveRecordedLap(launchConfig.sessionId, event.lap).catch(() => {});
          void enqueueOfflineEvent('LAP_RECORDED', event.lap, event.lap.endTimestampMs);
        } else if (
          event.type === 'TIMING_EVENT' &&
          event.timingEvent.type === 'SECTOR_1_COMPLETED'
        ) {
          void enqueueOfflineEvent(
            'SECTOR_SPLIT_RECORDED',
            {
              lapNumber: event.timingEvent.lapNumber,
              sector1Ms: event.timingEvent.sector1Ms,
              timestampMs: event.timingEvent.timestampMs,
            },
            event.timingEvent.timestampMs,
          );
        } else if (
          event.type === 'TIMING_EVENT' &&
          event.timingEvent.type === 'LAP_STARTED'
        ) {
          void triggerLapCrossingHaptic();
        }
      }

      if (completedLapThisTick) {
        setMaxLapSpeedMps(speedMps);
      } else {
        setMaxLapSpeedMps((prev) => Math.max(prev, speedMps));
      }
    },
    [enqueueOfflineEvent, launchConfig.sessionId],
  );

  // Conecta Supabase Realtime (pareamento + worker de drenagem + rádio 7s) quando configurado
  useEffect(() => {
    const bridge = bridgeRef.current;
    const queue = syncQueueRef.current;
    if (!shouldUseSupabase || !bridge || !queue || !launchConfig.pairingCode) {
      return;
    }

    let cancelled = false;
    let unsubscribeRadio: (() => void) | null = null;
    const worker = bridge.startBackgroundSyncWorker(queue, {
      intervalMs: 3_000,
      onStatsUpdated: (stats) => {
        if (!cancelled) setSyncStats(stats);
      },
    });

    void bridge
      .joinOrCreateSession({
        pairingCode: launchConfig.pairingCode,
        mode: launchConfig.mode,
        direction: launchConfig.direction,
        ...(launchConfig.mode === 'ENDURANCE'
          ? {
              targetRaceDurationMs: launchConfig.totalRaceMinutes * 60_000,
              targetStintDurationMs: launchConfig.targetStintMinutes * 60_000,
            }
          : {}),
      })
      .then((joined) => {
        if (cancelled) return;
        unsubscribeRadio = bridge.subscribePitMessages(joined.sessionId, (incoming) => {
          setMessages((prev) => [incoming, ...prev.filter((m) => m.id !== incoming.id)]);
          void triggerPitMessageHaptic(incoming.priority);
        });
        void worker.triggerNow();
      })
      .catch(() => {
        // Offline-first: falha de pareamento inicial mantém tudo gravando no SQLite local
      });

    return () => {
      cancelled = true;
      worker.stop();
      unsubscribeRadio?.();
      bridge.dispose();
    };
  }, [
    launchConfig.direction,
    launchConfig.mode,
    launchConfig.pairingCode,
    launchConfig.targetStintMinutes,
    launchConfig.totalRaceMinutes,
    shouldUseSupabase,
  ]);

  // Grava evento inicial da sessão na fila offline
  useEffect(() => {
    void enqueueOfflineEvent(
      'SESSION_STARTED',
      {
        mode: launchConfig.mode,
        trackId: trackConfig.id,
        direction: trackConfig.direction,
        driver: launchConfig.primaryDriver,
      },
      launchConfig.useSimulator ? 1_000 : Date.now(),
    );
  }, [
    enqueueOfflineEvent,
    launchConfig.mode,
    launchConfig.primaryDriver,
    launchConfig.useSimulator,
    trackConfig.direction,
    trackConfig.id,
  ]);

  // Fonte de GPS: Simulador RBC embutido OU receptor GPS real via expo-location
  useEffect(() => {
    if (launchConfig.useSimulator) {
      const simulator = new DebugGpsSimulator({
        config: trackConfig,
        sessionId: launchConfig.sessionId,
        startTimeMs: 1_000,
        playbackSpeed: 8,
        sampleIntervalMs: 500,
      });

      simulator.start((tick) => {
        processIncomingSample(tick.sample);
        if (tick.incomingMessage) {
          const incoming = tick.incomingMessage;
          setMessages((prev) => [...prev, incoming]);
          void triggerPitMessageHaptic(incoming.priority);
        }
      });

      return () => {
        simulator.stop();
      };
    }

    let isMounted = true;
    let subscription: GpsSubscription | null = null;

    void subscribeHighPrecisionGps((sample) => {
      if (isMounted) {
        processIncomingSample(sample);
      }
    })
      .then((sub) => {
        if (!isMounted) {
          sub.remove();
          return;
        }
        subscription = sub;
      })
      .catch((err: unknown) => {
        if (isMounted) {
          setGpsStatus((prev) => ({
            ...prev,
            errorMessage: err instanceof Error ? err.message : 'Erro ao iniciar GPS.',
          }));
        }
      });

    // Ticker suave de 100 ms no modo real para atualizar o cronômetro ao vivo e expirar banners de 7 s
    const liveClockTimer = setInterval(() => {
      const now = Date.now();
      setCurrentTimestampMs(now);
      if (sessionManagerRef.current) {
        setSnapshot(sessionManagerRef.current.getSnapshot(now));
      }
    }, 100);

    return () => {
      isMounted = false;
      subscription?.remove();
      clearInterval(liveClockTimer);
    };
  }, [launchConfig.sessionId, launchConfig.useSimulator, processIncomingSample, trackConfig]);

  // Alterna entrada no box -> saída com troca de piloto no modo ENDURANCE
  const handlePitStopAction = useCallback(() => {
    const manager = sessionManagerRef.current;
    if (!manager) return;

    const nowMs = launchConfig.useSimulator ? currentTimestampMs : Date.now();
    const currentStatus = manager.getSnapshot(nowMs).status;

    if (currentStatus === 'RUNNING') {
      const step = manager.enterPit(nowMs);
      setSnapshot(step.snapshot);
      void triggerPitMessageHaptic('URGENT');
      void enqueueOfflineEvent('STINT_ENDED', { timestampMs: nowMs }, nowMs);
    } else if (currentStatus === 'IN_PIT') {
      nextDriverToggleRef.current = !nextDriverToggleRef.current;
      const nextDriver = nextDriverToggleRef.current
        ? launchConfig.secondaryDriver
        : launchConfig.primaryDriver;
      const step = manager.exitPit({
        nextDriver,
        timestampMs: nowMs,
      });
      setSnapshot(step.snapshot);
      void triggerLapCrossingHaptic();
      void enqueueOfflineEvent('STINT_STARTED', { nextDriver, timestampMs: nowMs }, nowMs);
    }
  }, [
    currentTimestampMs,
    enqueueOfflineEvent,
    launchConfig.primaryDriver,
    launchConfig.secondaryDriver,
    launchConfig.useSimulator,
  ]);

  const handleAcknowledgeMessage = useCallback(
    (messageId: string) => {
      const nowMs = launchConfig.useSimulator ? currentTimestampMs : Date.now();
      setMessages((prev) =>
        prev.map((msg) => (msg.id === messageId ? acknowledgePitMessage(msg, nowMs) : msg)),
      );
      void enqueueOfflineEvent('PIT_MESSAGE_ACKED', { messageId, acknowledgedAtMs: nowMs }, nowMs);
    },
    [currentTimestampMs, enqueueOfflineEvent, launchConfig.useSimulator],
  );

  const injectTestPitMessage = useCallback(
    (preset: PitMessagePreset, priority?: PitMessagePriority, customText?: string) => {
      const nowMs = launchConfig.useSimulator ? currentTimestampMs : Date.now();
      const message = createPitMessage({
        id: `local-msg-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
        sessionId: launchConfig.sessionId,
        preset,
        ...(customText ? { text: customText } : {}),
        ...(priority ? { priority } : {}),
        senderName: 'Pit Wall',
        createdAtMs: nowMs,
      });
      setMessages((prev) => [...prev, message]);
      void triggerPitMessageHaptic(message.priority);
    },
    [currentTimestampMs, launchConfig.sessionId, launchConfig.useSimulator],
  );

  return {
    trackConfig,
    snapshot,
    currentTimestampMs,
    messages,
    gpsStatus,
    syncStats,
    currentSpeedMps,
    maxLapSpeedMps,
    handlePitStopAction,
    handleAcknowledgeMessage,
    injectTestPitMessage,
  };
}
