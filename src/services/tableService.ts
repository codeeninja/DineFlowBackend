import crypto from 'crypto';
import { Transaction } from 'sequelize';
import { sequelize, Floor, RestaurantTable, TableSession, User } from '../models';
import type { TableStatus } from '../models/RestaurantTable';
import { ApiError } from '../utils/ApiError';
import type { CreateTableInput, UpdateTableInput } from '../validation/tableSchemas';

/**
 * Explicit table-status state machine. Keys are the CURRENT status, values
 * are the statuses that may be transitioned to directly from it via the
 * manual `PATCH /tables/:tableId/status` endpoint. `occupied` is
 * deliberately unreachable here - a table only becomes occupied by opening a
 * table session (`openSession`), never by a free-form status write, so an
 * "occupied" table always has a corresponding active `TableSession` row.
 */
const MANUAL_STATUS_TRANSITIONS: Record<TableStatus, TableStatus[]> = {
  available: ['reserved', 'out_of_service'],
  reserved: ['available', 'out_of_service'],
  occupied: ['out_of_service'],
  awaiting_cleaning: ['available', 'out_of_service'],
  out_of_service: ['available'],
};

/** Statuses a table must be in for a new session to be openable on it. */
const SESSION_OPENABLE_FROM: TableStatus[] = ['available', 'reserved'];

function generateQrToken(): string {
  // Long, unguessable, URL-safe token embedded in the table's printed QR
  // code (`/order/:qrToken`). Generated server-side only - never client
  // supplied - and public by design (it's meant to be scanned), so unlike a
  // refresh/reset token it is stored and looked up in plaintext.
  return crypto.randomBytes(24).toString('base64url');
}

export async function listTables(restaurantId: string) {
  const tables = await RestaurantTable.findAll({
    where: { restaurantId },
    include: [
      { model: Floor, as: 'floor' },
      { model: TableSession, as: 'sessions', where: { status: 'active' }, required: false },
    ],
    order: [['tableNumber', 'ASC']],
  });
  return tables;
}

async function findTableOrThrow(restaurantId: string, tableId: string): Promise<RestaurantTable> {
  const table = await RestaurantTable.findOne({ where: { id: tableId, restaurantId } });
  if (!table) {
    throw ApiError.notFound('Table not found');
  }
  return table;
}

export async function getTable(restaurantId: string, tableId: string) {
  const table = await RestaurantTable.findOne({
    where: { id: tableId, restaurantId },
    include: [
      { model: Floor, as: 'floor' },
      { model: TableSession, as: 'sessions', where: { status: 'active' }, required: false },
    ],
  });
  if (!table) {
    throw ApiError.notFound('Table not found');
  }
  return table;
}

export async function createTable(restaurantId: string, input: CreateTableInput) {
  const floor = await Floor.findOne({ where: { id: input.floorId, restaurantId } });
  if (!floor) {
    throw ApiError.badRequest('floorId does not refer to a floor in this restaurant');
  }

  const existing = await RestaurantTable.findOne({
    where: { restaurantId, tableNumber: input.tableNumber },
  });
  if (existing) {
    throw ApiError.conflict(`Table number "${input.tableNumber}" already exists for this restaurant`);
  }

  const table = await RestaurantTable.create({
    restaurantId,
    floorId: input.floorId,
    tableNumber: input.tableNumber,
    capacity: input.capacity,
    status: 'available',
    qrToken: generateQrToken(),
  });
  return table;
}

export async function updateTable(restaurantId: string, tableId: string, input: UpdateTableInput) {
  const table = await findTableOrThrow(restaurantId, tableId);

  if (input.floorId !== undefined) {
    const floor = await Floor.findOne({ where: { id: input.floorId, restaurantId } });
    if (!floor) {
      throw ApiError.badRequest('floorId does not refer to a floor in this restaurant');
    }
    table.floorId = input.floorId;
  }

  if (input.tableNumber !== undefined && input.tableNumber !== table.tableNumber) {
    const existing = await RestaurantTable.findOne({
      where: { restaurantId, tableNumber: input.tableNumber },
    });
    if (existing) {
      throw ApiError.conflict(`Table number "${input.tableNumber}" already exists for this restaurant`);
    }
    table.tableNumber = input.tableNumber;
  }

  if (input.capacity !== undefined) table.capacity = input.capacity;

  await table.save();
  return table;
}

export async function deleteTable(restaurantId: string, tableId: string): Promise<void> {
  const table = await findTableOrThrow(restaurantId, tableId);

  const activeSession = await TableSession.findOne({ where: { tableId: table.id, status: 'active' } });
  if (activeSession) {
    throw ApiError.conflict('Cannot delete a table with an active session. Close the session first.');
  }

  await table.destroy();
}

export async function updateTableStatus(
  restaurantId: string,
  tableId: string,
  nextStatus: TableStatus,
): Promise<RestaurantTable> {
  return sequelize.transaction(async (transaction) => {
    const table = await RestaurantTable.findOne({
      where: { id: tableId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!table) {
      throw ApiError.notFound('Table not found');
    }

    const allowed = MANUAL_STATUS_TRANSITIONS[table.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw ApiError.badRequest(
        `Cannot transition table status from "${table.status}" to "${nextStatus}". ` +
          `Allowed next statuses: ${allowed.length ? allowed.join(', ') : '(none - use the session endpoints)'}.`,
      );
    }

    table.status = nextStatus;
    await table.save({ transaction });
    return table;
  });
}

export async function getQrInfo(restaurantId: string, tableId: string) {
  const table = await findTableOrThrow(restaurantId, tableId);
  return {
    tableId: table.id,
    tableNumber: table.tableNumber,
    qrToken: table.qrToken,
    orderPath: `/order/${table.qrToken}`,
  };
}

export async function listSessions(restaurantId: string, tableId: string) {
  await findTableOrThrow(restaurantId, tableId);
  const sessions = await TableSession.findAll({
    where: { tableId },
    include: [{ model: User, as: 'openedByUser', attributes: ['id', 'name', 'email'] }],
    order: [['openedAt', 'DESC']],
  });
  return sessions;
}

/**
 * Opens a new active session on a table. Concurrency-safe: the table row is
 * locked `FOR UPDATE` for the duration of the transaction, so two concurrent
 * requests for the SAME table serialize on this lock - the second one only
 * proceeds after the first commits (at which point it sees the table is no
 * longer `available`/`reserved`, or sees the just-created active session,
 * and is rejected). The partial unique index
 * `table_sessions_one_active_per_table` is a database-level backstop in
 * case this code path is ever bypassed.
 */
export async function openSession(
  restaurantId: string,
  tableId: string,
  openedBy: string | null,
): Promise<TableSession> {
  return sequelize.transaction(async (transaction) => {
    const table = await RestaurantTable.findOne({
      where: { id: tableId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!table) {
      throw ApiError.notFound('Table not found');
    }

    if (!SESSION_OPENABLE_FROM.includes(table.status)) {
      throw ApiError.conflict(
        `Cannot open a session on a table that is "${table.status}". ` +
          `Table must be ${SESSION_OPENABLE_FROM.join(' or ')}.`,
      );
    }

    const existingActive = await TableSession.findOne({
      where: { tableId: table.id, status: 'active' },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (existingActive) {
      throw ApiError.conflict('This table already has an active session.');
    }

    const session = await TableSession.create(
      {
        tableId: table.id,
        status: 'active',
        openedAt: new Date(),
        openedBy,
      },
      { transaction },
    );

    table.status = 'occupied';
    await table.save({ transaction });

    return session;
  });
}

/**
 * Closes a table's active session (same locking strategy as `openSession`)
 * and moves the table into `awaiting_cleaning`.
 */
export async function closeSession(
  restaurantId: string,
  tableId: string,
  sessionId: string,
): Promise<TableSession> {
  return sequelize.transaction(async (transaction) => {
    const table = await RestaurantTable.findOne({
      where: { id: tableId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!table) {
      throw ApiError.notFound('Table not found');
    }

    const session = await TableSession.findOne({
      where: { id: sessionId, tableId: table.id },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!session) {
      throw ApiError.notFound('Table session not found');
    }
    if (session.status !== 'active') {
      throw ApiError.conflict('This session is already closed.');
    }

    session.status = 'closed';
    session.closedAt = new Date();
    await session.save({ transaction });

    table.status = 'awaiting_cleaning';
    await table.save({ transaction });

    return session;
  });
}

/** Used internally by reservationService when seating a reservation. */
export async function openSessionWithinTransaction(
  transaction: Transaction,
  restaurantId: string,
  tableId: string,
  openedBy: string | null,
): Promise<{ table: RestaurantTable; session: TableSession }> {
  const table = await RestaurantTable.findOne({
    where: { id: tableId, restaurantId },
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (!table) {
    throw ApiError.notFound('Table not found');
  }

  if (!SESSION_OPENABLE_FROM.includes(table.status)) {
    throw ApiError.conflict(
      `Cannot seat this reservation: table is "${table.status}" (must be ${SESSION_OPENABLE_FROM.join(' or ')}).`,
    );
  }

  const existingActive = await TableSession.findOne({
    where: { tableId: table.id, status: 'active' },
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (existingActive) {
    throw ApiError.conflict('This table already has an active session.');
  }

  // A customer-opened session (openedBy === null, i.e. a QR scan) gets a
  // random guest token that only the device which opened it ever receives -
  // this is what lets publicOrderService distinguish "the same customer
  // ordering a second round" from "a different device scanning/photographing
  // this table's QR code" (see publicOrderService.ts). Staff-opened sessions
  // don't get one: there's no customer device to prove, and a public/QR
  // order against a staff-opened session is correctly blocked outright since
  // no token can ever match.
  const guestToken = openedBy === null ? crypto.randomBytes(24).toString('base64url') : null;

  const session = await TableSession.create(
    { tableId: table.id, status: 'active', openedAt: new Date(), openedBy, guestToken },
    { transaction },
  );

  table.status = 'occupied';
  await table.save({ transaction });

  return { table, session };
}
