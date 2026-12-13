import * as SQLite from 'expo-sqlite';
import type {
  ListOutboxEventsFilter,
  OutboxEvent,
  SessionLapRecord,
  SyncEventType,
  SyncItemStatus,
  TelemetryStorageAdapter,
} from '@kartlink/core';

interface OutboxRow {
  event_id: string;
  session_id: string;
  type: string;
  payload_json: string;
  created_at_ms: number;
  status: string;
  attempts: number;
  max_attempts: number;
  next_retry_at_ms: number | null;
  last_error: string | null;
  synced_at_ms: number | null;
}

/**
 * Implementação offline-first de `TelemetryStorageAdapter` usando `expo-sqlite`.
 * Persiste no dispositivo Android tanto a fila `outbox_events` (usada pelo `SyncQueueManager`)
 * quanto o espelho local `recorded_laps` para consulta imediata mesmo sem sinal 4G/5G.
 */
export class SqliteTelemetryStorageAdapter implements TelemetryStorageAdapter {
  private readonly dbName: string;
  private dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

  constructor(dbName = 'kartlink_telemetry.db') {
    this.dbName = dbName;
  }

  private async getDb(): Promise<SQLite.SQLiteDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = this.initialize();
    }
    return this.dbPromise;
  }

  private async initialize(): Promise<SQLite.SQLiteDatabase> {
    const db = await SQLite.openDatabaseAsync(this.dbName);

    await db.execAsync(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS outbox_events (
        event_id TEXT PRIMARY KEY NOT NULL,
        session_id TEXT NOT NULL,
        type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL,
        status TEXT NOT NULL,
        attempts INTEGER NOT NULL,
        max_attempts INTEGER NOT NULL,
        next_retry_at_ms INTEGER,
        last_error TEXT,
        synced_at_ms INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_outbox_status_created
        ON outbox_events(status, created_at_ms ASC);

      CREATE TABLE IF NOT EXISTS recorded_laps (
        id TEXT PRIMARY KEY NOT NULL,
        session_id TEXT NOT NULL,
        lap_number INTEGER NOT NULL,
        stint_number INTEGER NOT NULL,
        driver_name TEXT NOT NULL,
        s1_ms REAL,
        s2_ms REAL,
        lap_time_ms REAL NOT NULL,
        is_pit_lap INTEGER NOT NULL,
        recorded_at_ms INTEGER NOT NULL
      );
    `);

    return db;
  }

  public async saveEvent(event: OutboxEvent): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT OR IGNORE INTO outbox_events (
        event_id, session_id, type, payload_json, created_at_ms,
        status, attempts, max_attempts, next_retry_at_ms, last_error, synced_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        event.eventId,
        event.sessionId,
        event.type,
        JSON.stringify(event.payload),
        event.createdAtMs,
        event.status,
        event.attempts,
        event.maxAttempts,
        event.nextRetryAtMs,
        event.lastError,
        event.syncedAtMs,
      ],
    );
  }

  public async getEventById(eventId: string): Promise<OutboxEvent | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<OutboxRow>(
      'SELECT * FROM outbox_events WHERE event_id = ?',
      [eventId],
    );
    return row ? this.mapRowToEvent(row) : null;
  }

  public async listEvents(filter: ListOutboxEventsFilter = {}): Promise<OutboxEvent[]> {
    const db = await this.getDb();
    const clauses: string[] = [];
    const params: Array<string> = [];

    if (filter.sessionId !== undefined) {
      clauses.push('session_id = ?');
      params.push(filter.sessionId);
    }
    if (filter.status !== undefined) {
      clauses.push('status = ?');
      params.push(filter.status);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await db.getAllAsync<OutboxRow>(
      `SELECT * FROM outbox_events ${where} ORDER BY created_at_ms ASC`,
      params,
    );

    return rows.map((row) => this.mapRowToEvent(row));
  }

  public async updateEvent(event: OutboxEvent): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `UPDATE outbox_events
       SET status = ?, attempts = ?, next_retry_at_ms = ?, last_error = ?, synced_at_ms = ?
       WHERE event_id = ?`,
      [
        event.status,
        event.attempts,
        event.nextRetryAtMs,
        event.lastError,
        event.syncedAtMs,
        event.eventId,
      ],
    );
  }

  public async clearSyncedEvents(olderThanMs?: number): Promise<number> {
    const db = await this.getDb();
    if (olderThanMs === undefined) {
      const result = await db.runAsync("DELETE FROM outbox_events WHERE status = 'SYNCED'");
      return result.changes;
    }
    const result = await db.runAsync(
      "DELETE FROM outbox_events WHERE status = 'SYNCED' AND synced_at_ms < ?",
      [olderThanMs],
    );
    return result.changes;
  }

  /**
   * Salva localmente o espelho da volta gravada para histórico offline imediato.
   */
  public async saveRecordedLap(sessionId: string, lap: SessionLapRecord): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO recorded_laps (
        id, session_id, lap_number, stint_number, driver_name,
        s1_ms, s2_ms, lap_time_ms, is_pit_lap, recorded_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `${sessionId}:${lap.lapNumber}`,
        sessionId,
        lap.lapNumber,
        lap.stintNumber,
        lap.driverName,
        lap.sector1Ms,
        lap.sector2Ms,
        lap.lapTimeMs,
        lap.isPitLap ? 1 : 0,
        lap.endTimestampMs,
      ],
    );
  }

  private mapRowToEvent(row: OutboxRow): OutboxEvent {
    return {
      eventId: row.event_id,
      sessionId: row.session_id,
      type: row.type as SyncEventType,
      payload: JSON.parse(row.payload_json) as unknown,
      createdAtMs: row.created_at_ms,
      status: row.status as SyncItemStatus,
      attempts: row.attempts,
      maxAttempts: row.max_attempts,
      nextRetryAtMs: row.next_retry_at_ms,
      lastError: row.last_error,
      syncedAtMs: row.synced_at_ms,
    };
  }
}
