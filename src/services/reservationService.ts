import { Op, Transaction } from 'sequelize';
import { sequelize, Reservation, RestaurantTable } from '../models';
import { ApiError } from '../utils/ApiError';
import { openSessionWithinTransaction } from './tableService';
import type { CreateReservationInput, UpdateReservationInput } from '../validation/reservationSchemas';

/** Reservation statuses that still "hold" a table slot (i.e. can conflict with a new booking). */
const BLOCKING_STATUSES = ['pending', 'confirmed', 'seated'] as const;

function reservationWindow(reservationTime: Date, durationMinutes: number): { start: Date; end: Date } {
  const start = reservationTime;
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  return { start, end };
}

/**
 * Finds a conflicting (overlapping, non-cancelled/completed/no-show)
 * reservation for the same table. Must be called with `transaction` set to
 * the SAME transaction that is holding the table's row lock (see
 * `createReservation`), otherwise this check is not race-free.
 */
async function findConflict(
  tableId: string,
  start: Date,
  end: Date,
  transaction: Transaction,
  excludeReservationId?: string,
): Promise<Reservation | null> {
  // Overlap test: existing.start < new.end AND existing.end > new.start.
  // Narrow with a SQL filter on `reservation_time < end` (sargable, uses the
  // index), then finish the overlap check (which needs duration_minutes) in
  // JS - the candidate set per table is tiny, and this avoids a fragile raw
  // interval-arithmetic literal. `lock: UPDATE` is layered on top of the
  // caller already holding the table's row lock, so this read is race-free
  // within that same transaction.
  const where: Record<string, unknown> = {
    tableId,
    status: { [Op.in]: BLOCKING_STATUSES as unknown as string[] },
    reservationTime: { [Op.lt]: end },
  };
  if (excludeReservationId) {
    where.id = { [Op.ne]: excludeReservationId };
  }

  const candidates = await Reservation.findAll({ where, transaction, lock: Transaction.LOCK.UPDATE });
  return (
    candidates.find((candidate) => {
      const candidateEnd = new Date(candidate.reservationTime.getTime() + candidate.durationMinutes * 60_000);
      return candidateEnd > start;
    }) ?? null
  );
}

export async function listReservations(
  restaurantId: string,
  filters: { date?: string; status?: string } = {},
) {
  const where: Record<string, unknown> = { restaurantId };

  if (filters.status) {
    where.status = filters.status;
  }
  if (filters.date) {
    const dayStart = new Date(`${filters.date}T00:00:00.000Z`);
    const dayEnd = new Date(`${filters.date}T23:59:59.999Z`);
    where.reservationTime = { [Op.between]: [dayStart, dayEnd] };
  }

  const reservations = await Reservation.findAll({
    where,
    include: [{ model: RestaurantTable, as: 'table' }],
    order: [['reservationTime', 'ASC']],
  });
  return reservations;
}

async function findReservationOrThrow(restaurantId: string, reservationId: string): Promise<Reservation> {
  const reservation = await Reservation.findOne({ where: { id: reservationId, restaurantId } });
  if (!reservation) {
    throw ApiError.notFound('Reservation not found');
  }
  return reservation;
}

export async function createReservation(restaurantId: string, input: CreateReservationInput) {
  const durationMinutes = input.durationMinutes ?? 90;
  const { start, end } = reservationWindow(input.reservationTime, durationMinutes);

  return sequelize.transaction(async (transaction) => {
    if (input.tableId) {
      // Lock the table row for the duration of this transaction so two
      // concurrent booking attempts for the same table serialize: the
      // second transaction blocks here until the first commits (or rolls
      // back), at which point it will see the just-inserted reservation
      // when it runs the overlap check below.
      const table = await RestaurantTable.findOne({
        where: { id: input.tableId, restaurantId },
        transaction,
        lock: Transaction.LOCK.UPDATE,
      });
      if (!table) {
        throw ApiError.badRequest('tableId does not refer to a table in this restaurant');
      }

      const conflict = await findConflict(input.tableId, start, end, transaction);
      if (conflict) {
        throw ApiError.conflict(
          `This table is already booked from ${conflict.reservationTime.toISOString()} ` +
            `for ${conflict.durationMinutes} minutes, which overlaps the requested time.`,
        );
      }
    }

    const reservation = await Reservation.create(
      {
        restaurantId,
        tableId: input.tableId ?? null,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        partySize: input.partySize,
        reservationTime: input.reservationTime,
        durationMinutes,
        status: 'pending',
        specialRequests: input.specialRequests ?? null,
      },
      { transaction },
    );

    return reservation;
  });
}

export async function updateReservation(restaurantId: string, reservationId: string, input: UpdateReservationInput) {
  return sequelize.transaction(async (transaction) => {
    const reservation = await Reservation.findOne({
      where: { id: reservationId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!reservation) {
      throw ApiError.notFound('Reservation not found');
    }

    const nextTableId = input.tableId === undefined ? reservation.tableId : input.tableId;
    const nextReservationTime = input.reservationTime ?? reservation.reservationTime;
    const nextDuration = input.durationMinutes ?? reservation.durationMinutes;

    const timeOrTableChanged =
      nextTableId !== reservation.tableId ||
      nextReservationTime.getTime() !== reservation.reservationTime.getTime() ||
      nextDuration !== reservation.durationMinutes;

    if (nextTableId && timeOrTableChanged) {
      const table = await RestaurantTable.findOne({
        where: { id: nextTableId, restaurantId },
        transaction,
        lock: Transaction.LOCK.UPDATE,
      });
      if (!table) {
        throw ApiError.badRequest('tableId does not refer to a table in this restaurant');
      }

      const { start, end } = reservationWindow(nextReservationTime, nextDuration);
      const conflict = await findConflict(nextTableId, start, end, transaction, reservation.id);
      if (conflict) {
        throw ApiError.conflict(
          `This table is already booked from ${conflict.reservationTime.toISOString()} ` +
            `for ${conflict.durationMinutes} minutes, which overlaps the requested time.`,
        );
      }
    }

    if (input.tableId !== undefined) reservation.tableId = input.tableId;
    if (input.customerName !== undefined) reservation.customerName = input.customerName;
    if (input.customerPhone !== undefined) reservation.customerPhone = input.customerPhone;
    if (input.partySize !== undefined) reservation.partySize = input.partySize;
    if (input.reservationTime !== undefined) reservation.reservationTime = input.reservationTime;
    if (input.durationMinutes !== undefined) reservation.durationMinutes = input.durationMinutes;
    if (input.status !== undefined) reservation.status = input.status;
    if (input.specialRequests !== undefined) reservation.specialRequests = input.specialRequests;

    await reservation.save({ transaction });
    return reservation;
  });
}

export async function cancelReservation(restaurantId: string, reservationId: string) {
  const reservation = await findReservationOrThrow(restaurantId, reservationId);
  if (reservation.status === 'completed' || reservation.status === 'cancelled') {
    throw ApiError.conflict(`Cannot cancel a reservation that is already "${reservation.status}".`);
  }
  reservation.status = 'cancelled';
  await reservation.save();
  return reservation;
}

/**
 * Seats a reservation: assigns it to a table (if not already assigned),
 * opens a table session on that table (reusing the same concurrency-safe,
 * row-locked logic as the direct "open session" endpoint), and marks the
 * reservation as `seated`.
 */
export async function seatReservation(
  restaurantId: string,
  reservationId: string,
  tableIdOverride: string | undefined,
  openedBy: string | null,
) {
  return sequelize.transaction(async (transaction) => {
    const reservation = await Reservation.findOne({
      where: { id: reservationId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!reservation) {
      throw ApiError.notFound('Reservation not found');
    }
    if (reservation.status === 'cancelled' || reservation.status === 'no_show' || reservation.status === 'completed') {
      throw ApiError.conflict(`Cannot seat a reservation that is "${reservation.status}".`);
    }
    if (reservation.status === 'seated') {
      throw ApiError.conflict('This reservation is already seated.');
    }

    const tableId = tableIdOverride ?? reservation.tableId ?? undefined;
    if (!tableId) {
      throw ApiError.badRequest('tableId is required to seat a reservation that has no table assigned yet');
    }

    const { session } = await openSessionWithinTransaction(transaction, restaurantId, tableId, openedBy);

    reservation.tableId = tableId;
    reservation.status = 'seated';
    await reservation.save({ transaction });

    return { reservation, session };
  });
}
