/**
 * Estado de sincronização de um evento na fila offline-first (Outbox).
 */
export type SyncItemStatus = 'PENDING' | 'SYNCED' | 'FAILED';

/**
 * Tipos de eventos de telemetria e comunicação sincronizados com o backend.
 */
export type SyncEventType =
  | 'SESSION_STARTED'
  | 'SESSION_FINISHED'
  | 'STINT_STARTED'
  | 'STINT_ENDED'
  | 'SECTOR_SPLIT_RECORDED'
  | 'LAP_RECORDED'
  | 'PIT_MESSAGE_SENT'
  | 'PIT_MESSAGE_ACKED';

/**
 * Envelope imutável gravado na fila local (`OutboxQueue`) com chave de idempotência (`eventId`).
 */
export interface OutboxEvent<TPayload = unknown> {
  /** Identificador único (UUID) usado como chave de idempotência local e no banco remoto. */
  readonly eventId: string;
  readonly sessionId: string;
  readonly type: SyncEventType;
  readonly payload: TPayload;
  /** Timestamp de geração do evento (usado para drenagem estritamente cronológica). */
  readonly createdAtMs: number;
  readonly status: SyncItemStatus;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly nextRetryAtMs: number | null;
  readonly lastError: string | null;
  readonly syncedAtMs: number | null;
}

export interface ListOutboxEventsFilter {
  readonly sessionId?: string;
  readonly status?: SyncItemStatus;
}

/**
 * Contrato de persistência local (implementado futuramente com SQLite/AsyncStorage no mobile
 * e IndexedDB no pitwall; ou `InMemoryTelemetryStorageAdapter` em testes).
 */
export interface TelemetryStorageAdapter {
  saveEvent(event: OutboxEvent): Promise<void>;
  getEventById(eventId: string): Promise<OutboxEvent | null>;
  listEvents(filter?: ListOutboxEventsFilter): Promise<OutboxEvent[]>;
  updateEvent(event: OutboxEvent): Promise<void>;
  clearSyncedEvents(olderThanMs?: number): Promise<number>;
}

/**
 * Contrato de transporte remoto responsável por enviar um evento idempotente ao servidor/Supabase.
 */
export interface SyncTransport {
  pushEvent(event: OutboxEvent): Promise<void>;
}

export interface EnqueueEventInput<TPayload = unknown> {
  readonly eventId: string;
  readonly sessionId: string;
  readonly type: SyncEventType;
  readonly payload: TPayload;
  readonly createdAtMs: number;
  readonly maxAttempts?: number;
}

export interface EnqueueResult<TPayload = unknown> {
  /** Verdadeiro se foi inserido agora; falso se já existia na fila (idempotência). */
  readonly enqueued: boolean;
  readonly event: OutboxEvent<TPayload>;
}

export interface SyncDrainOptions {
  /** Indica se há conectividade de rede no momento. Padrão: true. */
  readonly isOnline?: boolean;
  /** Limite máximo de eventos enviados por ciclo de drenagem. Padrão: sem limite. */
  readonly batchSize?: number;
}

export interface SyncDrainResult {
  readonly skippedOffline: boolean;
  readonly processedCount: number;
  readonly syncedCount: number;
  readonly retryScheduledCount: number;
  readonly failedCount: number;
  readonly remainingPendingCount: number;
}

export interface SyncQueueStats {
  readonly total: number;
  readonly pending: number;
  readonly synced: number;
  readonly failed: number;
}
