export const KARTLINK_CORE_VERSION = '0.1.0';

export type {
  BoundingBox,
  CalibratedGate,
  EnduranceProjection,
  GateCrossing,
  GateRole,
  GeoCoordinate,
  GeoPoint,
  GpsSample,
  LapRecord,
  PaceEstimate,
  PaceTrend,
  Point2D,
  SessionDirection,
  TimingEvent,
  TimingGate,
  TimingPhase,
  TimingSnapshot,
  TrackConfiguration,
  TrackDefinition,
  TrackDirection,
  TrackLayout,
  TrackVariant,
} from './types';

export {
  DEFAULT_MIN_CROSSING_SPEED_KMH,
  EARTH_RADIUS_METERS,
  computeGateNormal,
  cross2D,
  detectGateCrossing,
  distanceMeters,
  dot2D,
  isValidCoordinate,
  isWithinBoundingBox,
  isWithinTrackBounds,
  projectToLocalMeters,
  unprojectFromLocalMeters,
  type GateCrossingOptions,
} from './geometry';

export {
  DEFAULT_GATE_HALF_WIDTH_METERS,
  createGateFromCenterPoint,
  invertCalibratedGate,
  normalizeHeadingDeg,
  type GateCalibratorMetadata,
} from './gate-calibrator';

export {
  isTrackConfiguration,
  resolveTrackSessionConfig,
  toTrackLayout,
} from './track-config';

export {
  TimingEngine,
  type TimingEngineOptions,
  type TimingStepResult,
} from './timingEngine';

export {
  computeMedian,
  estimatePace,
  projectEndurance,
  type EnduranceProjectionOptions,
  type PaceEstimatorOptions,
} from './paceEstimator';

export {
  RBC_RACING_MAIN_NORMAL,
  RBC_RACING_MAIN_REVERSE,
  withTrackDirection,
} from './tracks/rbcRacing';

export {
  RBC_RACING_TRACK,
  RBC_TRACADO_1,
  RBC_TRACADO_1_CLOCKWISE,
  RBC_TRACADO_1_COUNTER_CLOCKWISE,
  RBC_TRACADO_2,
  RBC_TRACADO_2_CLOCKWISE,
  RBC_TRACADO_2_COUNTER_CLOCKWISE,
} from './fixtures/rbc-racing';

// Fase 2 — Gestão de Sessão / Endurance, Rádio Pit Wall 7s e Fila Offline-First
export {
  PAIRING_DIGIT_ALPHABET,
  PAIRING_LETTER_ALPHABET,
  SessionManager,
  computeStintComparisons,
  formatPairingCode,
  generatePairingCode,
  isValidPairingCode,
  type DriverProfile,
  type EnduranceConfig,
  type EnduranceStateSnapshot,
  type ExitPitOptions,
  type GeneratePairingCodeOptions,
  type PitStopRecord,
  type SessionConfig,
  type SessionEvent,
  type SessionLapRecord,
  type SessionMode,
  type SessionSnapshot,
  type SessionStatus,
  type SessionStepResult,
  type StintComparisonMetric,
  type StintRecord,
  type ValidatePairingCodeOptions,
} from './session';

export {
  PIT_MESSAGE_PRESET_LABELS,
  PIT_MESSAGE_TTL_MS,
  acknowledgePitMessage,
  createPitMessage,
  getActiveBannerMessage,
  getRemainingBannerMs,
  isPitMessageActive,
  type ActiveBannerOptions,
  type CreatePitMessageInput,
  type PitMessage,
  type PitMessagePreset,
  type PitMessagePriority,
} from './radio';

export {
  DEFAULT_SYNC_BASE_BACKOFF_MS,
  DEFAULT_SYNC_MAX_ATTEMPTS,
  DEFAULT_SYNC_MAX_BACKOFF_MS,
  InMemoryTelemetryStorageAdapter,
  SyncQueueManager,
  type EnqueueEventInput,
  type EnqueueResult,
  type ListOutboxEventsFilter,
  type OutboxEvent,
  type SyncDrainOptions,
  type SyncDrainResult,
  type SyncEventType,
  type SyncItemStatus,
  type SyncQueueManagerOptions,
  type SyncQueueStats,
  type SyncTransport,
  type TelemetryStorageAdapter,
} from './sync';

// Fase 7 — Filtro de Ruído/Outliers GPS e Exportador de Sessões (CSV / JSON)
export {
  DEFAULT_MAX_GPS_ACCURACY_METERS,
  DEFAULT_MAX_KART_SPEED_KMH,
  DEFAULT_MAX_LONGITUDINAL_ACCEL_MPS2,
  filterGpsSample,
  type GpsFilterRejectionReason,
  type GpsFilterResult,
  type GpsSignalFilterOptions,
} from './gps';

export {
  SESSION_CSV_HEADERS,
  exportSessionToCsv,
  exportSessionToJson,
  resolveExportedLapType,
  type CsvDelimiter,
  type ExportCsvOptions,
  type ExportJsonOptions,
  type ExportedLapType,
  type SessionExportPayloadInput,
} from './export';
