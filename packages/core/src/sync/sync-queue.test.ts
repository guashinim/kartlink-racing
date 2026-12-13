import { describe, expect, it } from 'vitest';
import { InMemoryTelemetryStorageAdapter, SyncQueueManager } from './sync-queue';
import type { OutboxEvent, SyncTransport } from './types';

describe('SyncQueueManager — fila offline-first, idempotência e backoff exponencial', () => {
  it('enfileira eventos sem internet, impede duplicatas por eventId e drena em ordem cronológica ao reconectar', async () => {
    const storage = new InMemoryTelemetryStorageAdapter();
    const deliveredEvents: OutboxEvent[] = [];

    const transport: SyncTransport = {
      async pushEvent(event) {
        deliveredEvents.push(event);
      },
    };

    const queue = new SyncQueueManager({ storage, transport });

    // Enfileira eventos fora de ordem de chegada (timestamps 3000, 1000, 2000) enquanto offline
    const e3 = await queue.enqueue({
      eventId: 'uuid-lap-2',
      sessionId: 'sess-rbc-1',
      type: 'LAP_RECORDED',
      payload: { lapNumber: 2, lapTimeMs: 47_800 },
      createdAtMs: 3_000,
    });
    const e1 = await queue.enqueue({
      eventId: 'uuid-session-start',
      sessionId: 'sess-rbc-1',
      type: 'SESSION_STARTED',
      payload: { mode: 'ENDURANCE' },
      createdAtMs: 1_000,
    });
    const e2 = await queue.enqueue({
      eventId: 'uuid-lap-1',
      sessionId: 'sess-rbc-1',
      type: 'LAP_RECORDED',
      payload: { lapNumber: 1, lapTimeMs: 48_200 },
      createdAtMs: 2_000,
    });

    expect(e1.enqueued).toBe(true);
    expect(e2.enqueued).toBe(true);
    expect(e3.enqueued).toBe(true);

    // Tentativa de enfileirar duplicata com o mesmo eventId -> ignorada (idempotência)
    const duplicate = await queue.enqueue({
      eventId: 'uuid-lap-1',
      sessionId: 'sess-rbc-1',
      type: 'LAP_RECORDED',
      payload: { lapNumber: 1, lapTimeMs: 99_999 },
      createdAtMs: 9_999,
    });
    expect(duplicate.enqueued).toBe(false);
    expect(duplicate.event.createdAtMs).toBe(2_000);

    // Drenagem enquanto OFFLINE -> nada é enviado e todos permanecem PENDING
    const offlineDrain = await queue.drain(5_000, { isOnline: false });
    expect(offlineDrain.skippedOffline).toBe(true);
    expect(offlineDrain.processedCount).toBe(0);
    expect(offlineDrain.remainingPendingCount).toBe(3);
    expect(deliveredEvents).toHaveLength(0);

    // Reconexão 4G/5G -> drenagem estritamente cronológica (1000 -> 2000 -> 3000)
    const onlineDrain = await queue.drain(6_000, { isOnline: true });
    expect(onlineDrain.skippedOffline).toBe(false);
    expect(onlineDrain.syncedCount).toBe(3);
    expect(onlineDrain.remainingPendingCount).toBe(0);
    expect(deliveredEvents.map((e) => e.eventId)).toEqual([
      'uuid-session-start',
      'uuid-lap-1',
      'uuid-lap-2',
    ]);

    // Nova tentativa de enfileirar evento já sincronizado continua bloqueada pela idempotência
    const duplicateAfterSync = await queue.enqueue({
      eventId: 'uuid-lap-2',
      sessionId: 'sess-rbc-1',
      type: 'LAP_RECORDED',
      payload: { lapNumber: 2, lapTimeMs: 47_800 },
      createdAtMs: 3_000,
    });
    expect(duplicateAfterSync.enqueued).toBe(false);
    expect(duplicateAfterSync.event.status).toBe('SYNCED');

    const stats = await queue.getStats('sess-rbc-1');
    expect(stats).toEqual({ total: 3, pending: 0, synced: 3, failed: 0 });
  });

  it('aplica retry com backoff exponencial e marca FAILED após esgotar maxAttempts', async () => {
    const storage = new InMemoryTelemetryStorageAdapter();
    let shouldFail = true;
    let pushCalls = 0;

    const transport: SyncTransport = {
      async pushEvent() {
        pushCalls += 1;
        if (shouldFail) {
          throw new Error('503 Service Unavailable');
        }
      },
    };

    const queue = new SyncQueueManager({
      storage,
      transport,
      baseBackoffMs: 1_000,
      maxBackoffMs: 8_000,
      maxAttempts: 3,
    });

    await queue.enqueue({
      eventId: 'uuid-retry-1',
      sessionId: 'sess-1',
      type: 'PIT_MESSAGE_SENT',
      payload: { preset: 'BOX_THIS_LAP' },
      createdAtMs: 1_000,
    });

    // Tentativa 1 falha em t = 10_000 -> agenda próximo retry para 10_000 + 1_000 = 11_000
    const d1 = await queue.drain(10_000);
    expect(d1.retryScheduledCount).toBe(1);
    expect(d1.failedCount).toBe(0);
    expect(pushCalls).toBe(1);

    // Em t = 10_500 ainda está em backoff -> não tenta reenviar
    const dTooEarly = await queue.drain(10_500);
    expect(dTooEarly.processedCount).toBe(0);
    expect(pushCalls).toBe(1);

    // Tentativa 2 falha em t = 11_000 -> agenda próximo retry para 11_000 + 2_000 = 13_000
    const d2 = await queue.drain(11_000);
    expect(d2.retryScheduledCount).toBe(1);
    expect(pushCalls).toBe(2);

    // Tentativa 3 falha em t = 13_000 -> atingiu maxAttempts (3) -> status FAILED
    const d3 = await queue.drain(13_000);
    expect(d3.failedCount).toBe(1);
    expect(d3.remainingPendingCount).toBe(0);
    expect((await storage.getEventById('uuid-retry-1'))!.status).toBe('FAILED');

    // Rede volta e usuário dispara retryFailedEvents -> sincroniza com sucesso!
    shouldFail = false;
    const requeued = await queue.retryFailedEvents(20_000);
    expect(requeued).toBe(1);

    const dRecovered = await queue.drain(20_000);
    expect(dRecovered.syncedCount).toBe(1);
    expect((await storage.getEventById('uuid-retry-1'))!.status).toBe('SYNCED');
  });
});
