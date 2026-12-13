import type { PitMessage } from '../radio';
import type { SessionLapRecord, SessionSnapshot } from '../session';
import type { SessionDirection, TrackConfiguration, TrackVariant } from '../types';

export type CsvDelimiter = ';' | ',';
export type ExportedLapType = 'NORMAL' | 'IN_LAP' | 'OUT_LAP';

export interface ExportCsvOptions {
  /** Separador de colunas: `;` (padrão para Excel PT-BR) ou `,` (CSV internacional / Google Sheets). */
  readonly delimiter?: CsvDelimiter;
  /** Inclui BOM UTF-8 (`\uFEFF`) para acentos abrirem corretamente direto no Excel. Padrão: false. */
  readonly includeBom?: boolean;
}

export interface SessionExportPayloadInput {
  readonly snapshot: SessionSnapshot;
  readonly track?: Pick<TrackConfiguration, 'id' | 'name' | 'venue' | 'layoutCode' | 'direction'> | {
    readonly id: string;
    readonly name: string;
    readonly venue: string;
    readonly layoutCode: string;
    readonly direction: SessionDirection;
  };
  readonly variant?: Pick<TrackVariant, 'id' | 'name' | 'layoutCode' | 'venue'>;
  readonly messages?: readonly PitMessage[];
  /** Timestamp determinístico opcional da exportação em ms (evita depender de Date.now em testes). */
  readonly exportedAtMs?: number;
}

export interface ExportJsonOptions {
  /** Formata com indentação legível de 2 espaços. Padrão: true. */
  readonly pretty?: boolean;
}

export const SESSION_CSV_HEADERS = [
  'Volta',
  'Piloto_Stint',
  'Setor_1_s',
  'Setor_2_s',
  'Tempo_Volta_s',
  'Delta_Melhor_s',
  'Status_Valida',
  'Tipo_Volta',
  'Timestamp_ISO',
] as const;

function escapeCsvCell(value: string, delimiter: CsvDelimiter): string {
  if (
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatSecondsOrEmpty(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return '';
  }
  return (ms / 1_000).toFixed(3);
}

export function resolveExportedLapType(lap: SessionLapRecord): ExportedLapType {
  if (lap.isInLap) return 'IN_LAP';
  if (lap.isOutLap) return 'OUT_LAP';
  return 'NORMAL';
}

/**
 * Exporta todas as voltas de uma sessão para CSV compatível com Excel e Google Planilhas.
 *
 * Colunas geradas:
 * `Volta`, `Piloto_Stint`, `Setor_1_s`, `Setor_2_s`, `Tempo_Volta_s`, `Delta_Melhor_s`,
 * `Status_Valida`, `Tipo_Volta` (`NORMAL` | `IN_LAP` | `OUT_LAP`) e `Timestamp_ISO`.
 */
export function exportSessionToCsv(
  snapshot: SessionSnapshot,
  options: ExportCsvOptions = {},
): string {
  const { delimiter = ';', includeBom = false } = options;
  const bestLapMs = snapshot.timing.bestLapMs;

  const lines: string[] = [SESSION_CSV_HEADERS.join(delimiter)];

  for (const lap of snapshot.laps) {
    const deltaToBestMs = bestLapMs !== null ? lap.lapTimeMs - bestLapMs : null;
    const pilotStint = `${lap.driverName} (S${lap.stintNumber})`;
    const statusValida = lap.isValidForPace ? 'VALIDA' : 'INVALIDA';
    const tipoVolta = resolveExportedLapType(lap);
    const timestampIso = new Date(lap.endTimestampMs).toISOString();

    const row = [
      String(lap.lapNumber),
      pilotStint,
      formatSecondsOrEmpty(lap.sector1Ms),
      formatSecondsOrEmpty(lap.sector2Ms),
      formatSecondsOrEmpty(lap.lapTimeMs),
      formatSecondsOrEmpty(deltaToBestMs),
      statusValida,
      tipoVolta,
      timestampIso,
    ].map((cell) => escapeCsvCell(cell, delimiter));

    lines.push(row.join(delimiter));
  }

  const csvBody = lines.join('\n');
  return includeBom ? `\uFEFF${csvBody}` : csvBody;
}

/**
 * Exporta a sessão completa em JSON estruturado contendo metadados do traçado,
 * sentido (`CLOCKWISE`/`COUNTER_CLOCKWISE`), resumo estatístico de pace, stints/pit stops,
 * histórico completo de voltas e histórico de mensagens de 7 segundos do Pit Wall.
 */
export function exportSessionToJson(
  input: SessionExportPayloadInput,
  options: ExportJsonOptions = {},
): string {
  const { pretty = true } = options;
  const { snapshot, track, variant, messages = [], exportedAtMs } = input;

  const allStints = [
    ...snapshot.endurance.completedStints,
    ...(snapshot.endurance.activeStint ? [snapshot.endurance.activeStint] : []),
  ];

  const resolvedDirection: SessionDirection =
    track?.direction ??
    snapshot.sessionDirection ??
    (snapshot.direction === 'reverse' ? 'COUNTER_CLOCKWISE' : 'CLOCKWISE');

  const payload = {
    schemaVersion: '1.0.0',
    exportedAtIso: new Date(
      exportedAtMs ?? snapshot.timing.lastSampleTimestampMs ?? snapshot.startedAtMs ?? 0,
    ).toISOString(),
    track: {
      id: track?.id ?? snapshot.trackId,
      name: track?.name ?? variant?.name ?? snapshot.trackId,
      venue: track?.venue ?? variant?.venue ?? 'KartLink Racing',
      layoutCode: track?.layoutCode ?? variant?.layoutCode ?? 'UNKNOWN',
      direction: resolvedDirection,
    },
    session: {
      sessionId: snapshot.sessionId,
      pairingCode: snapshot.pairingCode ?? null,
      teamName: snapshot.teamName ?? null,
      mode: snapshot.mode,
      status: snapshot.status,
      startedAtMs: snapshot.startedAtMs,
      endedAtMs: snapshot.endedAtMs,
      elapsedSessionMs: snapshot.elapsedSessionMs,
    },
    summary: {
      totalLaps: snapshot.laps.length,
      cleanLaps: snapshot.cleanLaps.length,
      bestLapMs: snapshot.timing.bestLapMs,
      bestSector1Ms: snapshot.timing.bestSector1Ms,
      bestSector2Ms: snapshot.timing.bestSector2Ms,
      theoreticalBestLapMs: snapshot.timing.theoreticalBestLapMs,
      pace: snapshot.pace,
    },
    endurance: {
      stints: allStints,
      pitStops: snapshot.endurance.pitStops,
      enduranceProjection: snapshot.endurance.enduranceProjection,
    },
    laps: snapshot.laps.map((lap) => ({
      ...lap,
      lapType: resolveExportedLapType(lap),
      timestampIso: new Date(lap.endTimestampMs).toISOString(),
    })),
    pitMessages: messages.map((msg) => ({
      ...msg,
      createdAtIso: new Date(msg.createdAtMs).toISOString(),
      expiresAtIso: new Date(msg.expiresAtMs).toISOString(),
      acknowledgedAtIso:
        msg.acknowledgedAtMs !== null && msg.acknowledgedAtMs !== undefined
          ? new Date(msg.acknowledgedAtMs).toISOString()
          : null,
    })),
  };

  return pretty ? JSON.stringify(payload, null, 2) : JSON.stringify(payload);
}
