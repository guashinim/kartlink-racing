import type {
  EnqueueEventInput,
  EnqueueResult,
  ListOutboxEventsFilter,
  OutboxEvent,
  SyncDrainOptions,
  SyncDrainResult,
  SyncQueueStats,
  SyncTransport,
  TelemetryStorageAdapter,
} from './types';

export const DEFAULT_SYNC_BASE_BACKOFF_MS = 1_000;
export const DEFAULT_SYNC_MAX_BACKOFF_MS = 60_000;
export const DEFAULT_SYNC_MAX_ATTEMPTS = 5;

/**
 * Implementação em memória de `TelemetryStorageAdapter` para testes automatizados
 * e simulações determinísticas.
 */
export class InMemoryTelemetryStorageAdapter implements TelemetryStorageAdapter {
  private readonly store = new Map<string, OutboxEvent>();

  public async saveEvent(event: OutboxEvent): Promise<void> {
    this.store.set(event.eventId, { ...event });
  }

  public async getEventById(eventId: string): Promise<OutboxEvent | null> {
    const found = this.store.get(eventId);
    return found ? { ...found } : null;
  }

  public async listEvents(filter: ListOutboxEventsFilter = {}): Promise<OutboxEvent[]> {
    const results: OutboxEvent[] = [];
    for (const event of this.store.values()) {
      if (filter.sessionId !== undefined && event.sessionId !== filter.sessionId) {
        continue;
      }
      if (filter.status !== undefined && event.status !== filter.status) {
        continue;
      }
      results.push({ ...event });
    }
    return results;
  }

  public async updateEvent(event: OutboxEvent): Promise<void> {
    if (!this.store.has(event.eventId)) {
      throw new Error(`OutboxEvent "${event.eventId}" does not exist in storage.`);
    }
    this.store.set(event.eventId, { ...event });
  }

  public async clearSyncedEvents(olderThanMs?: number): Promise<number> {
    let removed = 0;
    for (const [id, event] of this.store.entries()) {
      if (event.status !== 'SYNCED') {
        continue;
      }
      if (olderThanMs === undefined || (event.syncedAtMs !== null && event.syncedAtMs < olderThanMs)) {
        this.store.delete(id);
        removed += 1;
      }
    }
    return removed;
  }
}

export interface SyncQueueManagerOptions {
  readonly storage: TelemetryStorageAdapter;
  readonly transport: SyncTransport;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly maxAttempts?: number;
}

/**
 * Gerenciador puro de fila offline-first (`OutboxQueue`) com:
 * - Idempotência garantida por `eventId` (evita duplicatas mesmo em reenvios);
 * - Ordenação estritamente cronológica (`createdAtMs` crescente) ao drenar para o servidor;
 * - Retry exponencial com backoff configurável e teto máximo (`maxBackoffMs`).
 */
export class SyncQueueManager {
  private readonly storage: TelemetryStorageAdapter;
  private readonly transport: SyncTransport;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly maxAttempts: number;

  constructor(options: SyncQueueManagerOptions) {
    this.storage = options.storage;
    this.transport = options.transport;
    this.baseBackoffMs = options.baseBackoffMs ?? DEFAULT_SYNC_BASE_BACKOFF_MS;
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_SYNC_MAX_BACKOFF_MS;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_SYNC_MAX_ATTEMPTS;

    if (!Number.isFinite(this.baseBackoffMs) || this.baseBackoffMs <= 0) {
      throw new Error('baseBackoffMs must be a positive finite number.');
    }
    if (!Number.isFinite(this.maxBackoffMs) || this.maxBackoffMs < this.baseBackoffMs) {
      throw new Error('maxBackoffMs must be >= baseBackoffMs.');
    }
    if (!Number.isInteger(this.maxAttempts) || this.maxAttempts <= 0) {
      throw new Error('maxAttempts must be a positive integer.');
    }
  }

  /**
   * Calcula o intervalo de espera exponencial para a tentativa `attemptNumber` (1-indexed):
   *   backoff = min(maxBackoffMs, baseBackoffMs * 2^(attemptNumber - 1))
   */
  public computeBackoffMs(attemptNumber: number): number {
    const exponent = Math.max(0, attemptNumber - 1);
    return Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** exponent);
  }

  /**
   * Grava um novo evento na fila local de forma idempotente.
   * Se `eventId` já existir no armazenamento local, ignora a duplicata e retorna o registro original.
   */
  public async enqueue<TPayload>(
    input: EnqueueEventInput<TPayload>,
  ): Promise<EnqueueResult<TPayload>> {
    if (!input.eventId.trim()) {
      throw new Error('OutboxEvent eventId must be non-empty.');
    }
    if (!input.sessionId.trim()) {
      throw new Error('OutboxEvent sessionId must be non-empty.');
    }
    if (!Number.isFinite(input.createdAtMs)) {
      throw new Error('OutboxEvent createdAtMs must be finite.');
    }

    const existing = await this.storage.getEventById(input.eventId);
    if (existing !== null) {
      return {
        enqueued: false,
        event: existing as OutboxEvent<TPayload>,
      };
    }

    const event: OutboxEvent<TPayload> = {
      eventId: input.eventId,
      sessionId: input.sessionId,
      type: input.type,
      payload: input.payload,
      createdAtMs: input.createdAtMs,
      status: 'PENDING',
      attempts: 0,
      maxAttempts: input.maxAttempts ?? this.maxAttempts,
      nextRetryAtMs: null,
      lastError: null,
      syncedAtMs: null,
    };

    await this.storage.saveEvent(event);

    return {
      enqueued: true,
      event,
    };
  }

  /**
   * Drena os eventos pendentes elegíveis no instante `currentTimestampMs` em ordem
   * estritamente cronológica (`createdAtMs` ascendente).
   */
  public async drain(
    currentTimestampMs: number,
    options: SyncDrainOptions = {},
  ): Promise<SyncDrainResult> {
    if (!Number.isFinite(currentTimestampMs)) {
      throw new Error('currentTimestampMs must be a finite number.');
    }

    const { isOnline = true, batchSize } = options;

    const allPending = await this.storage.listEvents({ status: 'PENDING' });
    if (!isOnline) {
      return {
        skippedOffline: true,
        processedCount: 0,
        syncedCount: 0,
        retryScheduledCount: 0,
        failedCount: 0,
        remainingPendingCount: allPending.length,
      };
    }

    // Seleciona apenas pendentes cujo backoff já venceu e ordena cronologicamente
    const eligible = allPending
      .filter((item) => item.nextRetryAtMs === null || item.nextRetryAtMs <= currentTimestampMs)
      .sort((a, b) => {
        if (a.createdAtMs !== b.createdAtMs) {
          return a.createdAtMs - b.createdAtMs;
        }
        return a.eventId.localeCompare(b.eventId);
      });

    const toProcess = batchSize !== undefined ? eligible.slice(0, Math.max(0, batchSize)) : eligible;

    let processedCount = 0;
    let syncedCount = 0;
    let retryScheduledCount = 0;
    let failedCount = 0;

    for (const event of toProcess) {
      processedCount += 1;
      try {
        await this.transport.pushEvent(event);
        const syncedEvent: OutboxEvent = {
          ...event,
          status: 'SYNCED',
          attempts: event.attempts + 1,
          nextRetryAtMs: null,
          lastError: null,
          syncedAtMs: currentTimestampMs,
        };
        await this.storage.updateEvent(syncedEvent);
        syncedCount += 1;
      } catch (err) {
        const nextAttempts = event.attempts + 1;
        const errorMessage = err instanceof Error ? err.message : String(err);

        if (nextAttempts >= event.maxAttempts) {
          const failedEvent: OutboxEvent = {
            ...event,
            status: 'FAILED',
            attempts: nextAttempts,
            nextRetryAtMs: null,
            lastError: errorMessage,
          };
          await this.storage.updateEvent(failedEvent);
          failedCount += 1;
        } else {
          const backoffMs = this.computeBackoffMs(nextAttempts);
          const retryEvent: OutboxEvent = {
            ...event,
            status: 'PENDING',
            attempts: nextAttempts,
            nextRetryAtMs: currentTimestampMs + backoffMs,
            lastError: errorMessage,
          };
          await this.storage.updateEvent(retryEvent);
          retryScheduledCount += 1;
        }
      }
    }

    const remainingPending = await this.storage.listEvents({ status: 'PENDING' });

    return {
      skippedOffline: false,
      processedCount,
      syncedCount,
      retryScheduledCount,
      failedCount,
      remainingPendingCount: remainingPending.length,
    };
  }

  /**
   * Reabilita eventos em estado `FAILED` para nova tentativa manual quando a rede estabilizar.
   */
  public async retryFailedEvents(currentTimestampMs: number): Promise<number> {
    const failedEvents = await this.storage.listEvents({ status: 'FAILED' });
    for (const event of failedEvents) {
      await this.storage.updateEvent({
        ...event,
        status: 'PENDING',
        attempts: 0,
        nextRetryAtMs: currentTimestampMs,
        lastError: null,
      });
    }
    return failedEvents.length;
  }

  /**
   * Retorna contadores resumidos da fila de sincronização.
   */
  public async getStats(sessionId?: string): Promise<SyncQueueStats> {
    const events = await this.storage.listEvents(sessionId ? { sessionId } : {});
    let pending = 0;
    let synced = 0;
    let failed = 0;

    for (const event of events) {
      if (event.status === 'PENDING') pending += 1;
      else if (event.status === 'SYNCED') synced += 1;
      else if (event.status === 'FAILED') failed += 1;
    }

    return {
      total: events.length,
      pending,
      synced,
      failed,
    };
  }
}
