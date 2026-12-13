export const KARTLINK_CORE_VERSION = '0.1.0';

export type {
  BoundingBox,
  EnduranceProjection,
  GateCrossing,
  GeoCoordinate,
  GpsSample,
  LapRecord,
  PaceEstimate,
  PaceTrend,
  Point2D,
  TimingEvent,
  TimingGate,
  TimingPhase,
  TimingSnapshot,
  TrackDirection,
  TrackLayout,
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
  type GateCrossingOptions,
} from './geometry';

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
