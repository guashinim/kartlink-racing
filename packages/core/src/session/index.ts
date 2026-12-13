export type {
  DriverProfile,
  EnduranceConfig,
  EnduranceStateSnapshot,
  PitStopRecord,
  SessionConfig,
  SessionEvent,
  SessionLapRecord,
  SessionMode,
  SessionSnapshot,
  SessionStatus,
  StintRecord,
} from './types';

export {
  SessionManager,
  type ExitPitOptions,
  type SessionStepResult,
} from './session-manager';

export {
  PAIRING_DIGIT_ALPHABET,
  PAIRING_LETTER_ALPHABET,
  formatPairingCode,
  generatePairingCode,
  isValidPairingCode,
  type GeneratePairingCodeOptions,
  type ValidatePairingCodeOptions,
} from './pairing';

export {
  computeStintComparisons,
  type StintComparisonMetric,
} from './stint-analytics';
