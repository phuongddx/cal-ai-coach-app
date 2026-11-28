/**
 * The real SQLite `SyncStore` (spec D4), on Drizzle over expo-sqlite — now on
 * the Swift tables: `diary_entries` (+ `diary_entry_details`) mirrors, the
 * `pending_ops` outbox and the single-row `sync_state` cursor.
 *
 * - A local write is one transaction: the mirror row (+ its detail row), the
 *   pending op. A delete writes the tombstoned mirror row and queues the
 *   tombstone op.
 * - Push acks run through the sync merge repository's acknowledgement rules
 *   (canonical version bump + op delete) in one transaction.
 * - A pull page runs through the sync merge repository (LWW via
 *   `compareCanonicalVersions`, skips records with pending local intent) and
 *   writes the pulled details rows in the same transaction, then advances the
 *   cursor.
 *
 * The wire shapes stay the contract's meal records (`@coachcal/api-contract`);
 * this file maps between the meal wire shape and the Swift tables. The
 * `SyncStore` interface itself is unchanged, so the engine keeps working.
 */
import { and, asc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';

import type { Meal, MealRecord, PullResponse, SyncOperation } from '@coachcal/api-contract';
import { decodeDiaryEntrySnapshot, type PullResponse as MergePullResponse } from '@coachcal/core';
import type { DiaryEntry, DiaryEntryDetail } from '../repos/diaryEntryRepository';

import { diaryEntryDetails, diaryEntries, pendingOps, syncState } from '../db/schema';
import { entryToRow, rowToEntry, rowToDetail } from '../repos/diaryEntryRepository';
import { applyAcknowledgedRecord, applyPulledRow, enqueueDiaryOp } from '../repos/syncMergeRepository';
import { fromIso, inTransaction, toIso, type SqlDb } from '../repos/sqlDb';
import type { DueBatch, LocalMeal, OutboxEntry, SyncStore, UndecodableOperation } from './types';

type Db = SqlDb;

/**
 * The owner mirror rows carry when no session exists (fixture and debug mode). The demo user id from
 * SeedDataManager keeps the seed and the sync writes consistent. With a signed-in user the runtime
 * passes that user's id through `SqliteSyncStoreOptions.ownerId` and this constant is never read.
 */
export const LOCAL_OWNER_ID = 'de000000-0000-4000-8000-000000000001';

export type SqliteSyncStoreOptions = {
  /**
   * The user id new mirror rows are written for (Swift: the session's user id). Read on every write,
   * so a sign-in after the store was built takes effect at once. Defaults to the demo owner.
   */
  ownerId?: () => string;
};

/** Wire meals carry no slot; derive the details row's slot from eatenAt. */
function mealSlotFor(eatenAtIso: string): string {
  const hour = new Date(eatenAtIso).getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 15) return 'lunch';
  if (hour < 21) return 'dinner';
  return 'snacks';
}

function mealToEntry(
  meal: Meal,
  extras: { owner: string; deletedAt: Date | null; serverVersion: number; acceptedOpId: string | null; now: Date },
): DiaryEntry {
  return {
    id: meal.id,
    userId: extras.owner,
    displayText: meal.name,
    createdAt: new Date(meal.eatenAt),
    updatedAt: new Date(meal.updatedAt),
    deletedAt: extras.deletedAt,
    serverVersion: extras.serverVersion,
    acceptedOpId: extras.acceptedOpId,
    serverUpdatedAt: extras.now,
  };
}

function entryToLocalMeal(entry: DiaryEntry, detail: DiaryEntryDetail | null): LocalMeal {
  return {
    id: entry.id,
    eatenAt: entry.createdAt.toISOString(),
    name: entry.displayText,
    kcal: detail?.kcal ?? 0,
    proteinG: detail?.proteinG ?? 0,
    carbsG: detail?.carbsG ?? 0,
    fatG: detail?.fatG ?? 0,
    fiberG: detail?.fiberG ?? 0,
    updatedAt: entry.updatedAt.getTime(),
    deleted: entry.deletedAt !== null,
    serverVersion: entry.serverVersion,
    acceptedOpId: entry.acceptedOpId,
  };
}

function detailForMeal(meal: Meal, source: string): DiaryEntryDetail {
  return {
    entryId: meal.id,
    mealSlot: mealSlotFor(meal.eatenAt),
    title: meal.name,
    grams: null,
    kcal: meal.kcal,
    proteinG: meal.proteinG,
    carbsG: meal.carbsG,
    fatG: meal.fatG,
    fiberG: meal.fiberG,
    confidence: null,
    hiddenFatLikely: false,
    source,
    unresolved: false,
    scanId: null,
  };
}

async function readDetail(tx: Db, entryId: string): Promise<DiaryEntryDetail | null> {
  const rows = await tx.select().from(diaryEntryDetails).where(eq(diaryEntryDetails.entryId, entryId)).limit(1);
  return rows[0] === undefined ? null : rowToDetail(rows[0]);
}

export function createSqliteSyncStore(db: Db, options: SqliteSyncStoreOptions = {}): SyncStore {
  const ownerId = options.ownerId ?? (() => LOCAL_OWNER_ID);
  return {
    /** Local write = one transaction: mirror row + detail row + pending op. */
    async recordUpsert(meal, op) {
      await inTransaction(db, async (tx) => {
        const at = new Date(op.clientTimestamp);
        const entry = mealToEntry(meal, { owner: ownerId(), deletedAt: null, serverVersion: 0, acceptedOpId: null, now: at });
        await tx.insert(diaryEntries).values(entryToRow(entry)).onConflictDoUpdate({ target: diaryEntries.id, set: entryToRow(entry) });
        await tx
          .insert(diaryEntryDetails)
          .values(detailForMeal(meal, 'local'))
          .onConflictDoUpdate({ target: diaryEntryDetails.entryId, set: detailForMeal(meal, 'local') });
        await enqueueDiaryOp(tx, {
          opId: op.opId,
          recordId: op.recordId,
          kind: op.kind,
          clientTimestamp: at,
          createdAt: at,
          entry,
        });
      });
    },

    /** Local delete = one transaction: tombstone the mirror row, queue the op. */
    async recordDelete(recordId, op) {
      await inTransaction(db, async (tx) => {
        const at = new Date(op.clientTimestamp);
        const rows = await tx.select().from(diaryEntries).where(eq(diaryEntries.id, recordId)).limit(1);
        const existing = rows[0] === undefined ? null : rowToEntry(rows[0]);
        const entry = existing === null
          ? {
              id: recordId,
              userId: ownerId(),
              displayText: '',
              createdAt: at,
              updatedAt: at,
              deletedAt: at,
              serverVersion: 0,
              acceptedOpId: null,
              serverUpdatedAt: at,
            }
          : {
              ...existing,
              updatedAt: at,
              deletedAt: existing.deletedAt ?? at,
            };
        await tx.insert(diaryEntries).values(entryToRow(entry)).onConflictDoUpdate({ target: diaryEntries.id, set: entryToRow(entry) });
        await enqueueDiaryOp(tx, {
          opId: op.opId,
          recordId: op.recordId,
          kind: op.kind,
          clientTimestamp: at,
          createdAt: at,
          entry,
        });
      });
    },

    /** "Has pending local intent": a pending_ops row exists for the record id. */
    async hasPendingIntent(recordId) {
      const rows = await db
        .select({ opId: pendingOps.opId })
        .from(pendingOps)
        .where(eq(pendingOps.recordId, recordId))
        .limit(1);
      return rows.length > 0;
    },

    /** The single-row pull cursor. */
    async cursor() {
      const rows = await db.select().from(syncState).where(eq(syncState.id, 1)).limit(1);
      return rows[0]?.pullCursor ?? 0;
    },

    /** FIFO by created_at then op_id, not quarantined (whatever the retry time). */
    async pendingOperations(limit) {
      const rows = await db
        .select()
        .from(pendingOps)
        .where(eq(pendingOps.quarantined, false))
        .orderBy(asc(pendingOps.createdAt), asc(pendingOps.opId))
        .limit(limit);
      return decodableEntries(db, rows);
    },

    /**
     * Swift `dueOps`: FIFO, not quarantined, retry time passed or never set, at most `limit` rows. A row
     * whose snapshot does not decode (or whose table or kind is unsupported) is reported as
     * undecodable instead of being turned into a wire operation.
     *
     * One operation per record: before the batch is read, every older pending operation of a record
     * that has a newer one is removed as superseded (`dropSupersededOperations`), whatever its retry
     * time and wherever it would fall in the batches.
     */
    async dueOperations(limit, dueAt): Promise<DueBatch> {
      // The coalescing (two selects and a delete) and the batch read are ONE transaction: a write of the same
      // record cannot commit between them, whatever the driver does between statements. The wire meal of each
      // upsert op is read after it (`outboxEntryForRow`: the mirror row and the detail row on `db`). The
      // shipped driver runs every statement synchronously, so no statement of another writer runs between
      // the COMMIT and those reads; an async driver would need the meals built on the transaction.
      const rows = await inTransaction(db, async (tx) => {
        await dropSupersededOperations(tx);
        return tx
          .select()
          .from(pendingOps)
          .where(
            and(
              eq(pendingOps.quarantined, false),
              or(isNull(pendingOps.nextRetryAt), lte(pendingOps.nextRetryAt, toIso(new Date(dueAt)))),
            ),
          )
          .orderBy(asc(pendingOps.createdAt), asc(pendingOps.opId))
          .limit(limit);
      });
      const operations: OutboxEntry[] = [];
      const undecodable: UndecodableOperation[] = [];
      for (const row of rows) {
        const reason = undecodableReason(row);
        if (reason === null) {
          operations.push(await outboxEntryForRow(db, row));
        } else {
          undecodable.push({ opId: row.opId, attempts: row.dispatchAttempts, reason });
        }
      }
      return { operations, undecodable };
    },

    /** Quarantined operations (rows that do not decode are left out: they have no wire shape). */
    async quarantinedOperations() {
      const rows = await db
        .select()
        .from(pendingOps)
        .where(eq(pendingOps.quarantined, true))
        .orderBy(asc(pendingOps.createdAt), asc(pendingOps.opId));
      return decodableEntries(db, rows);
    },

    /** The mirror row + its detail row, as the wire LocalMeal. */
    async getMeal(recordId) {
      const rows = await db.select().from(diaryEntries).where(eq(diaryEntries.id, recordId)).limit(1);
      const row = rows[0];
      if (row === undefined) return null;
      return entryToLocalMeal(rowToEntry(row), await readDetail(db, recordId));
    },

    /** All mirror rows, oldest edit first. */
    async listMeals() {
      const rows = await db.select().from(diaryEntries).orderBy(asc(diaryEntries.updatedAt));
      const meals: LocalMeal[] = [];
      for (const row of rows) {
        meals.push(entryToLocalMeal(rowToEntry(row), await readDetail(db, row.id)));
      }
      return meals;
    },

    async outboxCount() {
      const rows = await db.select({ count: sql<number>`count(*)` }).from(pendingOps);
      return Number(rows[0]?.count ?? 0);
    },

    /**
     * Push acks, one transaction. Every acknowledged op leaves the outbox. When no newer op is pending
     * for the record, the record the server returned is applied: a winning op keeps its local content
     * and gets the canonical version stamped; a losing op (the server answers `applied` with the
     * winner's record) has that record written into the mirror and the details rows like a pulled row,
     * so this device does not keep its rejected text under the winner's version. With a newer op
     * pending the mirror stays untouched.
     */
    async applyPushAcks(entries) {
      await inTransaction(db, async (tx) => {
        for (const { op, record } of entries) {
          const outcome = await applyAcknowledgedRecord(
            tx,
            { opId: op.opId, serverVersion: record.serverVersion, acceptedOpId: record.acceptedOpId ?? '', duplicate: false },
            pulledRowFor(record),
            ownerId(),
            new Date(record.updatedAt),
          );
          if (outcome === 'applied' && !record.deleted) {
            const detail = detailForMeal(mealFromRecord(record), 'sync');
            await tx
              .insert(diaryEntryDetails)
              .values({ ...detail })
              .onConflictDoUpdate({ target: diaryEntryDetails.entryId, set: { ...detail } });
          }
        }
      });
    },

    /**
     * One pull page, one transaction: the merge repository applies the rows
     * (LWW, pending-intent skip), the pulled detail rows are written in the
     * same transaction, the cursor advances last.
     */
    async applyPullPage(rows: PullResponse['rows'], newCursor: number) {
      await inTransaction(db, async (tx) => {
        for (const { record } of rows) {
          const applied = await applyPulledRow(tx, pulledRowFor(record), ownerId(), new Date());
          // Details are local-only (I4): write them only for rows the merge
          // actually applied, and only for live content — a tombstone never
          // carries nutrition.
          if (applied && !record.deleted) {
            const detail = detailForMeal(mealFromRecord(record), 'sync');
            await tx
              .insert(diaryEntryDetails)
              .values({ ...detail })
              .onConflictDoUpdate({ target: diaryEntryDetails.entryId, set: { ...detail } });
          }
        }
        const states = await tx.select().from(syncState).where(eq(syncState.id, 1)).limit(1);
        if (states[0] !== undefined) {
          await tx.update(syncState).set({ pullCursor: newCursor }).where(eq(syncState.id, 1));
        }
      });
    },

    /** Failed attempt (Swift `markFailed`): bump the attempt counter, set when the op is due again. */
    async markAttempts(opIds, lastError, retryAt) {
      if (opIds.length === 0) return;
      const retry = retryAt === null ? null : toIso(new Date(retryAt));
      for (const opId of opIds) {
        await db
          .update(pendingOps)
          .set({ dispatchAttempts: sql`${pendingOps.dispatchAttempts} + 1`, nextRetryAt: retry })
          .where(eq(pendingOps.opId, opId));
      }
      void lastError; // pending_ops has no error column (Swift parity)
    },

    /** Dead letter per op: stays in the table, leaves the due batch. */
    async quarantine(opIds, lastError) {
      if (opIds.length === 0) return;
      for (const opId of opIds) {
        await db
          .update(pendingOps)
          .set({ quarantined: true, dispatchAttempts: sql`${pendingOps.dispatchAttempts} + 1`, nextRetryAt: null })
          .where(eq(pendingOps.opId, opId));
      }
      void lastError;
    },

    /** Empties mirrors, details, pending ops; resets the cursor row. */
    async reset() {
      await inTransaction(db, async (tx) => {
        await tx.delete(diaryEntries);
        await tx.delete(diaryEntryDetails);
        await tx.delete(pendingOps);
        await tx.delete(syncState);
        await tx.insert(syncState).values({ id: 1, pullCursor: 0 });
      });
    },
  };
}

/** The merge repository's pulled-row shape for a wire meal record. */
function pulledRowFor(record: MealRecord): MergePullResponse['rows'][number] {
  return {
    table: 'diary_entries',
    recordId: record.id,
    snapshot: {
      id: record.id,
      displayText: record.name,
      deletedAt: record.deleted ? toIso(new Date(record.updatedAt)) : null,
      serverVersion: record.serverVersion,
      acceptedOpId: record.acceptedOpId,
    },
  };
}

function mealFromRecord(record: MealRecord): Meal {
  return {
    id: record.id,
    eatenAt: record.eatenAt,
    name: record.name,
    kcal: record.kcal,
    proteinG: record.proteinG,
    carbsG: record.carbsG,
    fatG: record.fatG,
    fiberG: record.fiberG,
    updatedAt: record.updatedAt,
  };
}

/** Why a stored op cannot become a wire operation, or null when it can (Swift: the snapshot decode). */
function undecodableReason(row: typeof pendingOps.$inferSelect): string | null {
  if (row.tableName !== 'diary_entries') return `unsupported sync table ${row.tableName}`;
  if (row.kind !== 'upsert' && row.kind !== 'tombstone') return `unsupported mutation kind ${row.kind}`;
  try {
    decodeDiaryEntrySnapshot(JSON.parse(row.snapshot));
  } catch (error) {
    return error instanceof Error ? error.message : 'the snapshot does not decode';
  }
  return null;
}

/** Ids per `IN (...)` list: far below SQLite's bound-variable limit. */
const ID_CHUNK = 400;

/**
 * Removes the pending operations that a newer pending operation of the same record supersedes.
 *
 * An operation carries no payload of its own: `outboxEntryForRow` builds the wire meal of EVERY upsert from
 * the current mirror row, so two pending upserts of one record travel as the same meal with the same
 * `updatedAt`. The server applies the first and answers the second as a loser (its `updatedAt` is not
 * greater than the one it just stored), and the acknowledgement of a loser rebuilds the mirror and the
 * detail row from the wire (grams, confidence, scan id and source are lost). A tombstone behind an upsert,
 * or an upsert behind a tombstone, has the same shape. The newest operation (the highest rowid: insertion
 * order, whatever the clock said) already says everything the older ones say, so only it may travel.
 *
 * Only operations that are not quarantined take part in the groups (a dead letter stays for the person to
 * see), and the survivor of a group is its newest row that decodes: an undecodable row that sits AFTER it
 * keeps counting its attempts and never costs a valid older operation its place, but an undecodable row
 * that sits BEFORE it is deleted with the rest, so it never reaches the poison path or the dead-letter
 * list while a newer valid operation of the record exists. A group is keyed by `record_id` alone, not by
 * table and record. A record whose rows are all undecodable keeps them all.
 *
 * It runs on the handle of the transaction `dueOperations` opens (it takes no transaction of its own), so
 * the selects, the delete and the batch read that follows are one unit. Nothing is deleted when no record
 * has two operations.
 */
async function dropSupersededOperations(db: Db): Promise<void> {
  const crowded = db
    .select({ recordId: pendingOps.recordId })
    .from(pendingOps)
    .where(eq(pendingOps.quarantined, false))
    .groupBy(pendingOps.recordId)
    .having(sql`count(*) > 1`);
  const rows = await db
    .select()
    .from(pendingOps)
    .where(and(eq(pendingOps.quarantined, false), inArray(pendingOps.recordId, crowded)))
    .orderBy(asc(sql`rowid`));
  if (rows.length === 0) return;

  const byRecord = new Map<string, Array<typeof pendingOps.$inferSelect>>();
  for (const row of rows) byRecord.set(row.recordId, [...(byRecord.get(row.recordId) ?? []), row]);

  const superseded: string[] = [];
  for (const group of byRecord.values()) {
    let newest = -1;
    group.forEach((row, index) => {
      if (undecodableReason(row) === null) newest = index;
    });
    for (const row of group.slice(0, Math.max(newest, 0))) superseded.push(row.opId);
  }
  if (superseded.length === 0) return;

  for (let start = 0; start < superseded.length; start += ID_CHUNK) {
    await db.delete(pendingOps).where(inArray(pendingOps.opId, superseded.slice(start, start + ID_CHUNK)));
  }
}

async function decodableEntries(db: Db, rows: Array<typeof pendingOps.$inferSelect>): Promise<OutboxEntry[]> {
  const entries: OutboxEntry[] = [];
  for (const row of rows) {
    if (undecodableReason(row) === null) entries.push(await outboxEntryForRow(db, row));
  }
  return entries;
}

/**
 * Rebuilds the wire operation from the Swift tables: the op's meal fields
 * come from the mirror row + its detail row (the snapshot column carries the
 * diary snapshot only).
 */
async function outboxEntryForRow(db: Db, row: typeof pendingOps.$inferSelect): Promise<OutboxEntry> {
  const clientTimestamp = fromIso(row.clientTimestamp).getTime();
  const op: SyncOperation =
    row.kind === 'tombstone'
      ? { opId: row.opId, recordId: row.recordId, kind: 'tombstone', clientTimestamp }
      : {
          opId: row.opId,
          recordId: row.recordId,
          kind: 'upsert',
          clientTimestamp,
          meal: await mealForOp(db, row.recordId),
        };
  return {
    op,
    attempts: row.dispatchAttempts,
    state: row.quarantined ? 'quarantined' : 'pending',
    lastError: null,
    createdAt: fromIso(row.createdAt).getTime(),
    nextRetryAt: row.nextRetryAt === null ? null : fromIso(row.nextRetryAt).getTime(),
  };
}

/** The op's meal fields come from the mirror row + its detail row. */
async function mealForOp(db: Db, recordId: string): Promise<Meal> {
  const entries = await db.select().from(diaryEntries).where(eq(diaryEntries.id, recordId)).limit(1);
  const entryRow = entries[0];
  if (entryRow === undefined) {
    // The mirror row is gone (an ack removed it mid-retry): an empty meal
    // keeps the batch shape valid; the server answers duplicate and the op
    // drains on the next ack pass.
    return {
      id: recordId,
      eatenAt: '1970-01-01T00:00:00.000Z',
      name: '',
      kcal: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
      fiberG: 0,
      updatedAt: 0,
    };
  }
  const detail = await readDetail(db, recordId);
  const local = entryToLocalMeal(rowToEntry(entryRow), detail);
  return {
    id: local.id,
    eatenAt: local.eatenAt,
    name: local.name,
    kcal: local.kcal,
    proteinG: local.proteinG,
    carbsG: local.carbsG,
    fatG: local.fatG,
    fiberG: local.fiberG,
    updatedAt: local.updatedAt,
  };
}

/** Shape of a `diary_entries` row (exported for tests and the console). */
export type DiaryEntryRow = typeof diaryEntries.$inferSelect;
