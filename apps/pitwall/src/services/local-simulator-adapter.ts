import {
  RBC_TRACADO_1,
  SessionManager,
  acknowledgePitMessage,
  createPitMessage,
  formatPairingCode,
  generatePairingCode,
  resolveTrackSessionConfig,
  unprojectFromLocalMeters,
  type DriverProfile,
  type GeoPoint,
  type GpsSample,
  type PitMessage,
  type SessionDirection,
  type SessionMode,
  type TrackConfiguration,
  type TrackVariant,
} from '@kartlink/core';
import type {
  PitWallConnectOptions,
  PitWallCreateSessionOptions,
  PitWallDataAdapter,
  PitWallState,
  SendPitMessageInput,
} from './pitwall-data-service';

const DEFAULT_DRIVER_QUEUE: readonly DriverProfile[] = [
  { id: 'drv-1', name: 'Samuel', code: 'SAM' },
  { id: 'drv-2', name: 'Lucas', code: 'LUC' },
  { id: 'drv-3', name: 'Rafael', code: 'RAF' },
];

const SIMULATED_LAP_SCRIPT: ReadonlyArray<{ readonly s1Ms: number; readonly s2Ms: number }> = [
  { s1Ms: 22_950, s2Ms: 25_650 }, // 48.600 s
  { s1Ms: 22_600, s2Ms: 25_500 }, // 48.100 s
  { s1Ms: 22_350, s2Ms: 25_350 }, // 47.700 s
  { s1Ms: 22_400, s2Ms: 25_100 }, // 47.500 s
  { s1Ms: 22_200, s2Ms: 25_200 }, // 47.400 s
  { s1Ms: 22_300, s2Ms: 25_050 }, // 47.350 s
];

function crossingPair(
  center: GeoPoint,
  validDirection: { x: number; y: number },
  crossingMs: number,
): [GpsSample, GpsSample] {
  const before = unprojectFromLocalMeters(
    { x: -10 * validDirection.x, y: -10 * validDirection.y },
    center,
  );
  const after = unprojectFromLocalMeters(
    { x: 10 * validDirection.x, y: 10 * validDirection.y },
    center,
  );
  return [
    { ...before, timestampMs: crossingMs - 500, accuracyMeters: 1.3, speedMps: 20 },
    { ...after, timestampMs: crossingMs + 500, accuracyMeters: 1.3, speedMps: 20 },
  ];
}

function feedSyntheticLap(
  manager: SessionManager,
  config: TrackConfiguration,
  lapStartMs: number,
  s1Ms: number,
  s2Ms: number,
): number {
  const splitMs = lapStartMs + s1Ms;
  const finishMs = splitMs + s2Ms;

  const [s1A, s1B] = crossingPair(config.sector1Split.center, config.sector1Split.validDirection, splitMs);
  manager.processSample(s1A);
  manager.processSample(s1B);

  const [sfA, sfB] = crossingPair(config.finishLine.center, config.finishLine.validDirection, finishMs);
  manager.processSample(sfA);
  manager.processSample(sfB);

  return finishMs;
}

export interface LocalSimulatorAdapterOptions {
  readonly enableLiveTimer?: boolean;
  readonly initialVariant?: TrackVariant;
  readonly initialDirection?: SessionDirection;
  readonly initialMode?: SessionMode;
  readonly pairingCode?: string;
}

/**
 * Adaptador local de demonstração/simulação do Pit Wall.
 * Executa o `SessionManager` real do `@kartlink/core` com dados sintéticos do RBC Racing,
 * gerando voltas ao vivo, trocas de stint, cálculo de pace/regressão e ciclo de 7 segundos
 * das mensagens sem exigir credenciais externas.
 */
export class LocalSimulatorAdapter implements PitWallDataAdapter {
  public readonly kind = 'local-simulator' as const;

  private readonly enableLiveTimer: boolean;
  private readonly listeners = new Set<(state: PitWallState) => void>();

  private pairingCode: string;
  private mode: SessionMode;
  private variant: TrackVariant;
  private direction: SessionDirection;
  private targetStintMinutes = 20;
  private driverQueue: readonly DriverProfile[] = DEFAULT_DRIVER_QUEUE;
  private driverCursor = 0;

  private trackConfig!: TrackConfiguration;
  private manager!: SessionManager;
  private messages: PitMessage[] = [];
  private lastLapFinishMs = 0;
  private currentTimestampMs = 0;
  private lapScriptIndex = 0;
  private messageSeq = 0;

  private liveClockTimer: ReturnType<typeof setInterval> | null = null;
  private nextLapTriggerMs = 0;
  private pendingAckTimers: Array<ReturnType<typeof setTimeout>> = [];

  constructor(options: LocalSimulatorAdapterOptions = {}) {
    this.enableLiveTimer = options.enableLiveTimer ?? true;
    this.pairingCode = options.pairingCode ?? 'RBC-402';
    this.mode = options.initialMode ?? 'ENDURANCE';
    this.variant = options.initialVariant ?? RBC_TRACADO_1;
    this.direction = options.initialDirection ?? 'CLOCKWISE';

    this.rebuildSimulatedSession();
  }

  public getState(): PitWallState {
    return {
      connectionStatus: 'LOCAL_SIMULATOR',
      pairingCode: this.pairingCode,
      mode: this.mode,
      variant: this.variant,
      direction: this.direction,
      trackConfig: this.trackConfig,
      snapshot: this.manager.getSnapshot(this.currentTimestampMs),
      currentTimestampMs: this.currentTimestampMs,
      messages: [...this.messages],
      driverQueue: this.getUpcomingDrivers(),
      targetStintMinutes: this.targetStintMinutes,
      errorMessage: null,
    };
  }

  public subscribe(listener: (state: PitWallState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async createSession(options: PitWallCreateSessionOptions): Promise<string> {
    const code = options.pairingCode
      ? formatPairingCode(options.pairingCode)
      : generatePairingCode({ prefix: 'RBC' });

    await this.connect({
      pairingCode: code,
      mode: options.mode,
      variant: options.variant,
      direction: options.direction,
      targetStintMinutes: options.targetStintMinutes,
    });

    return code;
  }

  public async connect(options: PitWallConnectOptions): Promise<void> {
    this.pairingCode = formatPairingCode(options.pairingCode) || 'RBC-402';
    if (options.mode) this.mode = options.mode;
    if (options.variant) this.variant = options.variant;
    if (options.direction) this.direction = options.direction;
    if (options.targetStintMinutes) this.targetStintMinutes = options.targetStintMinutes;

    this.rebuildSimulatedSession();
    this.startLiveLoop();
    this.emit();
  }

  public disconnect(): void {
    this.stopLiveLoop();
  }

  public async sendPitMessage(input: SendPitMessageInput): Promise<PitMessage> {
    this.messageSeq += 1;
    const nowMs = this.currentTimestampMs;
    const msg = createPitMessage({
      id: `pw-msg-${this.messageSeq}-${nowMs}`,
      sessionId: this.manager.getSnapshot(nowMs).sessionId,
      preset: input.preset,
      ...(input.text !== undefined ? { text: input.text } : {}),
      priority: input.priority,
      senderName: input.senderName ?? 'Pit Wall RBC',
      createdAtMs: nowMs,
    });

    this.messages = [msg, ...this.messages].slice(0, 20);
    this.emit();

    // No modo simulador ao vivo, simula confirmação (ACK) opcional do piloto após 3.5s para presets urgentes
    if (this.enableLiveTimer && msg.priority === 'URGENT') {
      const ackTimer = setTimeout(() => {
        const ackTime = this.currentTimestampMs;
        if (ackTime < msg.expiresAtMs) {
          this.messages = this.messages.map((item) =>
            item.id === msg.id ? acknowledgePitMessage(item, ackTime) : item,
          );
          this.emit();
        }
      }, 3_800);
      this.pendingAckTimers.push(ackTimer);
    }

    return msg;
  }

  public async triggerManualPitEntry(): Promise<void> {
    const snap = this.manager.getSnapshot(this.currentTimestampMs);
    if (snap.status === 'RUNNING') {
      this.manager.enterPit(this.currentTimestampMs);
      this.emit();
    }
  }

  public async triggerManualPitExit(nextDriver?: DriverProfile): Promise<void> {
    const snap = this.manager.getSnapshot(this.currentTimestampMs);
    if (snap.status !== 'IN_PIT') {
      return;
    }

    let chosenDriver = nextDriver;
    if (!chosenDriver) {
      this.driverCursor = (this.driverCursor + 1) % this.driverQueue.length;
      chosenDriver = this.driverQueue[this.driverCursor]!;
    }

    this.manager.exitPit({
      nextDriver: chosenDriver,
      timestampMs: this.currentTimestampMs,
      targetStintDurationMs: this.targetStintMinutes * 60_000,
    });
    this.emit();
  }

  public updateTargetStintMinutes(minutes: number): void {
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) {
      return;
    }
    this.targetStintMinutes = Math.round(minutes);
    this.rebuildSimulatedSession();
    this.startLiveLoop();
    this.emit();
  }

  public setTrackAndDirection(variant: TrackVariant, direction: SessionDirection): void {
    this.variant = variant;
    this.direction = direction;
    this.rebuildSimulatedSession();
    this.startLiveLoop();
    this.emit();
  }

  public setMode(mode: SessionMode): void {
    this.mode = mode;
    this.rebuildSimulatedSession();
    this.startLiveLoop();
    this.emit();
  }

  /**
   * Avança explicitamente o relógio do simulador (útil para testes determinísticos).
   */
  public advanceClockMs(deltaMs: number): void {
    this.currentTimestampMs += deltaMs;
    this.emit();
  }

  private rebuildSimulatedSession(): void {
    this.stopLiveLoop();

    this.trackConfig = resolveTrackSessionConfig(this.variant, this.direction);
    const nowWallMs = Date.now();
    // Calcula duração exata das voltas iniciais para que a última volta feche logo antes de `nowWallMs`
    // (evitando saltos artificiais no relógio entre as voltas iniciais e as próximas voltas ao vivo)
    const seededDurationMs =
      this.mode === 'ENDURANCE'
        ? 10_000 +
          48_500 +
          48_700 +
          48_900 +
          49_100 +
          63_000 +
          56_500 +
          48_100 +
          47_700 +
          47_400 +
          47_200
        : 10_000 + 48_800 + 48_200 + 47_900 + 47_600 + 47_300 + 47_250;
    const sessionStartMs = nowWallMs - seededDurationMs - 4_000;
    this.driverCursor = 0;

    this.manager = new SessionManager({
      sessionId: `sim-${this.pairingCode.toLowerCase()}`,
      pairingCode: this.pairingCode,
      teamName: 'KartLink RBC Racing',
      mode: this.mode,
      track: this.trackConfig,
      initialDriver: this.driverQueue[0]!,
      endurance: {
        totalRaceDurationMs: 60 * 60_000,
        targetStintDurationMs: this.targetStintMinutes * 60_000,
        pitWindowLeadTimeMs: 120_000,
      },
      paceOptions: {
        windowSize: 6,
      },
    });

    this.manager.start(sessionStartMs);

    // Largada
    let t = sessionStartMs + 10_000;
    const [sA, sB] = crossingPair(
      this.trackConfig.finishLine.center,
      this.trackConfig.finishLine.validDirection,
      t,
    );
    this.manager.processSample(sA);
    this.manager.processSample(sB);

    if (this.mode === 'ENDURANCE') {
      // Stint 1 (Samuel): 4 voltas limpas com leve degradação (+200 ms entre 3 últimas e 3 primeiras)
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 22_900, 25_600); // V1: 48.500 s
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 23_000, 25_700); // V2: 48.700 s
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 23_100, 25_800); // V3: 48.900 s
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 23_200, 25_900); // V4: 49.100 s

      // Simula 1 troca de piloto no box (inLap + pit stop realista de 32.0 s + outLap)
      const pitEnterTime = t + 45_000;
      this.manager.enterPit(pitEnterTime);
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 23_100, 39_900); // V5 (inLap: 63.0s)

      this.driverCursor = 1;
      const pitExitTime = pitEnterTime + 32_000;
      this.manager.exitPit({
        nextDriver: this.driverQueue[1]!,
        timestampMs: pitExitTime,
        targetStintDurationMs: this.targetStintMinutes * 60_000,
      });

      // Stint 2 (Lucas): outLap + 4 voltas limpas em evolução (-300 ms entre 3 últimas e 3 primeiras)
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 31_000, 25_500); // V6 (outLap: 56.5s)
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 22_650, 25_450); // V7: 48.100 s
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 22_450, 25_250); // V8: 47.700 s
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 22_250, 25_150); // V9: 47.400 s
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 22_150, 25_050); // V10: 47.200 s
    } else {
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 23_150, 25_650); // 48.800 s
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 22_800, 25_400); // 48.200 s
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 22_550, 25_350); // 47.900 s
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 22_400, 25_200); // 47.600 s
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 22_200, 25_100); // 47.300 s
      t = feedSyntheticLap(this.manager, this.trackConfig, t, 22_350, 24_900); // 47.250 s
    }

    this.lastLapFinishMs = t;
    this.currentTimestampMs = Math.max(t + 1_000, nowWallMs);
    this.lapScriptIndex = 0;
    this.nextLapTriggerMs = this.currentTimestampMs + 10_000; // injeta nova volta simulada a cada 10s no demo

    // Mensagem histórica já expirada para demonstrar o log do rádio logo na abertura
    const historicalMsg = createPitMessage({
      id: 'pw-init-msg',
      sessionId: this.manager.getSnapshot(this.currentTimestampMs).sessionId,
      preset: 'PUSH_NOW',
      priority: 'NORMAL',
      senderName: 'Pit Wall RBC',
      createdAtMs: this.currentTimestampMs - 45_000,
    });
    this.messages = [acknowledgePitMessage(historicalMsg, this.currentTimestampMs - 42_000)];
  }

  private startLiveLoop(): void {
    if (!this.enableLiveTimer) {
      return;
    }
    this.stopLiveLoop();

    // Atualiza o relógio ao vivo a cada 200 ms para contagem regressiva suave dos 7 segundos e stints
    this.liveClockTimer = setInterval(() => {
      this.currentTimestampMs += 200;

      // Gera uma nova volta realista periodicamente enquanto não estiver no box
      const snap = this.manager.getSnapshot(this.currentTimestampMs);
      if (snap.status === 'RUNNING' && this.currentTimestampMs >= this.nextLapTriggerMs) {
        const plan = SIMULATED_LAP_SCRIPT[this.lapScriptIndex % SIMULATED_LAP_SCRIPT.length]!;
        this.lapScriptIndex += 1;
        // Encadeia sempre a partir de `lastLapFinishMs` para manter S1/S2 exatos sem saltos de relógio
        this.lastLapFinishMs = feedSyntheticLap(
          this.manager,
          this.trackConfig,
          this.lastLapFinishMs,
          plan.s1Ms,
          plan.s2Ms,
        );
        this.currentTimestampMs = Math.max(this.currentTimestampMs, this.lastLapFinishMs + 600);
        this.nextLapTriggerMs = this.currentTimestampMs + 10_000;
      }

      this.emit();
    }, 200);
  }

  private stopLiveLoop(): void {
    if (this.liveClockTimer !== null) {
      clearInterval(this.liveClockTimer);
      this.liveClockTimer = null;
    }
    for (const timer of this.pendingAckTimers) {
      clearTimeout(timer);
    }
    this.pendingAckTimers = [];
  }

  private getUpcomingDrivers(): readonly DriverProfile[] {
    const result: DriverProfile[] = [];
    for (let offset = 1; offset <= this.driverQueue.length; offset++) {
      result.push(this.driverQueue[(this.driverCursor + offset) % this.driverQueue.length]!);
    }
    return result;
  }

  private emit(): void {
    const snapshotState = this.getState();
    for (const listener of this.listeners) {
      listener(snapshotState);
    }
  }
}
