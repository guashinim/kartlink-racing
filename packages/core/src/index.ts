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
