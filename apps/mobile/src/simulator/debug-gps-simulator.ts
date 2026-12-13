import {
  createPitMessage,
  projectToLocalMeters,
  unprojectFromLocalMeters,
  type GpsSample,
  type PitMessage,
  type Point2D,
  type TrackConfiguration,
} from '@kartlink/core';

export interface SimulatedLapPlan {
  readonly s1Ms: number;
  readonly s2Ms: number;
}

export interface SimulationTickPayload {
  readonly sample: GpsSample;
  readonly incomingMessage?: PitMessage;
}

export interface DebugGpsSimulatorOptions {
  readonly config: TrackConfiguration;
  readonly sessionId: string;
  readonly startTimeMs?: number;
  /** Fator de aceleração do replay interativo (ex.: 10 = 10x mais rápido que tempo real). Padrão: 8. */
  readonly playbackSpeed?: number;
  /** Intervalo entre amostras GPS sintéticas em ms (ex.: 500 ms = 2 Hz). Padrão: 500. */
  readonly sampleIntervalMs?: number;
  readonly laps?: readonly SimulatedLapPlan[];
}

const DEFAULT_RBC_SIMULATION_LAPS: readonly SimulatedLapPlan[] = [
  { s1Ms: 22_800, s2Ms: 25_700 }, // Volta 1: 48.500 s (referência inicial)
  { s1Ms: 22_250, s2Ms: 25_950 }, // Volta 2: 48.200 s (melhor S1, -0.300 s)
  { s1Ms: 22_500, s2Ms: 25_150 }, // Volta 3: 47.650 s (melhor S2 e melhor volta, ideal = 47.400 s)
];

function lerpPoint(a: Point2D, b: Point2D, t: number): Point2D {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

/**
 * Constrói uma lista determinística de amostras GPS de 3 voltas completas sobre qualquer
 * `TrackConfiguration` (tanto `CLOCKWISE` quanto `COUNTER_CLOCKWISE`), cruzando ambos os
 * pórticos (`FINISH_LINE` e `SECTOR_1_SPLIT`) exatamente no sentido válido com velocidade
 * realista (~16–22 m/s) e incluindo mensagens programadas de 7 segundos do Pit Wall.
 */
export function buildRbcSimulationTimeline(
  options: DebugGpsSimulatorOptions,
): readonly SimulationTickPayload[] {
  const {
    config,
    sessionId,
    startTimeMs = 1_000,
    sampleIntervalMs = 500,
    laps = DEFAULT_RBC_SIMULATION_LAPS,
  } = options;

  const origin = config.origin;
  const finishCenter = projectToLocalMeters(config.finishLine.center, origin);
  const splitCenter = projectToLocalMeters(config.sector1Split.center, origin);
  const finishDir = config.finishLine.validDirection;
  const splitDir = config.sector1Split.validDirection;

  // Define pontos-chave de aproximação e saída de cada pórtico (±18 m na direção válida)
  const gateLeadMeters = 18;
  const finishBefore: Point2D = {
    x: finishCenter.x - finishDir.x * gateLeadMeters,
    y: finishCenter.y - finishDir.y * gateLeadMeters,
  };
  const finishAfter: Point2D = {
    x: finishCenter.x + finishDir.x * gateLeadMeters,
    y: finishCenter.y + finishDir.y * gateLeadMeters,
  };
  const splitBefore: Point2D = {
    x: splitCenter.x - splitDir.x * gateLeadMeters,
    y: splitCenter.y - splitDir.y * gateLeadMeters,
  };
  const splitAfter: Point2D = {
    x: splitCenter.x + splitDir.x * gateLeadMeters,
    y: splitCenter.y + splitDir.y * gateLeadMeters,
  };

  // Pontos intermediários suaves fora dos pórticos para simular o contorno da pista
  const midS1: Point2D = {
    x: (finishAfter.x + splitBefore.x) / 2 + finishDir.x * 35,
    y: (finishAfter.y + splitBefore.y) / 2 + finishDir.y * 35,
  };
  const midS2: Point2D = {
    x: (splitAfter.x + finishBefore.x) / 2 + splitDir.x * 35,
    y: (splitAfter.y + finishBefore.y) / 2 + splitDir.y * 35,
  };

  interface Keyframe {
    readonly t: number;
    readonly pt: Point2D;
  }

  // 18 m a 18 m/s = 1000 ms antes e 1000 ms depois do cruzamento -> velocidade constante no pórtico!
  const gateHalfTimeMs = 1_000;
  const firstCrossingMs = startTimeMs + gateHalfTimeMs;

  const keyframes: Keyframe[] = [
    { t: startTimeMs, pt: finishBefore },
    { t: firstCrossingMs, pt: finishCenter },
    { t: firstCrossingMs + gateHalfTimeMs, pt: finishAfter },
  ];

  const scheduledMessages: Array<{ triggerAtMs: number; message: PitMessage }> = [];

  let currentCrossingMs = firstCrossingMs;

  laps.forEach((lap, index) => {
    const splitCrossingMs = currentCrossingMs + lap.s1Ms;
    const midS1TimeMs = currentCrossingMs + lap.s1Ms / 2;

    keyframes.push({ t: midS1TimeMs, pt: midS1 });
    keyframes.push({ t: splitCrossingMs - gateHalfTimeMs, pt: splitBefore });
    keyframes.push({ t: splitCrossingMs, pt: splitCenter });
    keyframes.push({ t: splitCrossingMs + gateHalfTimeMs, pt: splitAfter });

    const finishCrossingMs = splitCrossingMs + lap.s2Ms;
    const midS2TimeMs = splitCrossingMs + lap.s2Ms / 2;

    keyframes.push({ t: midS2TimeMs, pt: midS2 });
    keyframes.push({ t: finishCrossingMs - gateHalfTimeMs, pt: finishBefore });
    keyframes.push({ t: finishCrossingMs, pt: finishCenter });
    keyframes.push({ t: finishCrossingMs + gateHalfTimeMs, pt: finishAfter });

    // Programa mensagens realistas do Pit Wall (janela de 7 segundos) durante a simulação
    if (index === 1) {
      const msgTime = Math.round(midS1TimeMs);
      scheduledMessages.push({
        triggerAtMs: msgTime,
        message: createPitMessage({
          id: `sim-msg-push-${sessionId}`,
          sessionId,
          preset: 'PUSH_NOW',
          priority: 'NORMAL',
          senderName: 'Pit Wall RBC',
          createdAtMs: msgTime,
        }),
      });
    } else if (index === 2) {
      const msgTime = Math.round(midS2TimeMs);
      scheduledMessages.push({
        triggerAtMs: msgTime,
        message: createPitMessage({
          id: `sim-msg-box-${sessionId}`,
          sessionId,
          preset: 'BOX_THIS_LAP',
          priority: 'URGENT',
          senderName: 'Chefe de Equipe',
          createdAtMs: msgTime,
        }),
      });
    }

    currentCrossingMs = finishCrossingMs;
  });

  const endTimeMs = keyframes[keyframes.length - 1]!.t;
  const timeline: SimulationTickPayload[] = [];
  const emittedMessageIds = new Set<string>();

  for (let t = startTimeMs; t <= endTimeMs; t += sampleIntervalMs) {
    let segIdx = 0;
    while (segIdx < keyframes.length - 2 && keyframes[segIdx + 1]!.t < t) {
      segIdx += 1;
    }

    const k0 = keyframes[segIdx]!;
    const k1 = keyframes[segIdx + 1]!;
    const dt = Math.max(1, k1.t - k0.t);
    const frac = Math.min(1, Math.max(0, (t - k0.t) / dt));
    const pt = lerpPoint(k0.pt, k1.pt, frac);
    const coord = unprojectFromLocalMeters(pt, origin);

    const segDist = Math.hypot(k1.pt.x - k0.pt.x, k1.pt.y - k0.pt.y);
    const speedMps = segDist / (dt / 1_000);

    const sample: GpsSample = {
      lat: coord.lat,
      lon: coord.lon,
      timestampMs: t,
      accuracyMeters: 1.4,
      speedMps,
    };

    const dueMsg = scheduledMessages.find(
      (item) => !emittedMessageIds.has(item.message.id) && t >= item.triggerAtMs,
    );
    if (dueMsg) {
      emittedMessageIds.add(dueMsg.message.id);
    }

    timeline.push({
      sample,
      ...(dueMsg ? { incomingMessage: dueMsg.message } : {}),
    });
  }

  return timeline;
}

/**
 * Controlador de replay GPS embutido para testar cronometragem, S1/S2, deltas, endurance
 * e mensagens de 7 segundos diretamente no emulador ou celular sem precisar ir à pista.
 */
export class DebugGpsSimulator {
  private readonly timeline: readonly SimulationTickPayload[];
  private readonly tickIntervalMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private cursor = 0;

  constructor(options: DebugGpsSimulatorOptions) {
    const sampleIntervalMs = options.sampleIntervalMs ?? 500;
    const playbackSpeed = Math.max(1, options.playbackSpeed ?? 8);
    this.timeline = buildRbcSimulationTimeline(options);
    this.tickIntervalMs = Math.max(30, Math.round(sampleIntervalMs / playbackSpeed));
  }

  public getTotalTicks(): number {
    return this.timeline.length;
  }

  public start(
    onTick: (payload: SimulationTickPayload) => void,
    onComplete?: () => void,
  ): void {
    this.stop();
    this.cursor = 0;

    this.timer = setInterval(() => {
      if (this.cursor >= this.timeline.length) {
        this.stop();
        onComplete?.();
        return;
      }

      const payload = this.timeline[this.cursor]!;
      this.cursor += 1;
      onTick(payload);
    }, this.tickIntervalMs);
  }

  public stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
