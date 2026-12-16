import { Op, UniqueConstraintError } from 'sequelize';
import { AttendanceRecord, RestaurantUser, User, Role } from '../models';
import { ApiError } from '../utils/ApiError';
import { toCsv } from './reportService';
import type { MarkAttendanceInput } from '../validation/attendanceSchemas';

/** "Today" as a YYYY-MM-DD string on the server's clock - same convention as
 * reportService's `fmt()` (UTC-based `toISOString().slice(0, 10)`), so dates
 * line up consistently with the rest of the app rather than drifting with
 * each server's local timezone. */
function todayDateStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function computeHours(clockInAt: Date | null, clockOutAt: Date | null): number | null {
  if (!clockInAt || !clockOutAt) return null;
  const ms = new Date(clockOutAt).getTime() - new Date(clockInAt).getTime();
  return Math.round((ms / 3_600_000) * 100) / 100;
}

type AttendanceStatus = 'not_clocked_in' | 'clocked_in' | 'clocked_out';

function statusFor(record: AttendanceRecord | null): AttendanceStatus {
  if (!record || !record.clockInAt) return 'not_clocked_in';
  if (!record.clockOutAt) return 'clocked_in';
  return 'clocked_out';
}

function toAttendanceShape(record: AttendanceRecord) {
  return {
    id: record.id,
    restaurantId: record.restaurantId,
    userId: record.userId,
    date: record.date,
    clockInAt: record.clockInAt,
    clockOutAt: record.clockOutAt,
    hoursWorked: computeHours(record.clockInAt, record.clockOutAt),
    method: record.method,
    markedByUserId: record.markedByUserId,
    status: statusFor(record),
  };
}

/**
 * The day's roster: every ACTIVE staff member of the restaurant, left-joined
 * with their attendance record for `date` (defaults to today) if one exists.
 * A staff member with no record yet still shows up, with a null `attendance`
 * and status `not_clocked_in` - this is the point of the left join (plain
 * `AttendanceRecord.findAll` would silently omit anyone who hasn't clocked
 * in yet).
 */
export async function getDailyRoster(restaurantId: string, date?: string) {
  const targetDate = date ?? todayDateStr();

  const memberships = await RestaurantUser.findAll({
    where: { restaurantId, isActive: true },
    include: [
      { model: User, as: 'user' },
      { model: Role, as: 'role' },
    ],
    order: [['createdAt', 'ASC']],
  });

  const records = await AttendanceRecord.findAll({ where: { restaurantId, date: targetDate } });
  const recordByUserId = new Map(records.map((r) => [r.userId, r]));

  const staff = memberships.map((membership) => {
    const user = membership.get('user') as User;
    const role = membership.get('role') as Role;
    const record = recordByUserId.get(user.id) ?? null;
    return {
      restaurantUserId: membership.id,
      user: { id: user.id, name: user.name, email: user.email },
      role: { id: role.id, name: role.name },
      status: statusFor(record),
      attendance: record ? toAttendanceShape(record) : null,
    };
  });

  return { date: targetDate, staff };
}

async function requireActiveMembership(restaurantId: string, userId: string): Promise<void> {
  const membership = await RestaurantUser.findOne({ where: { restaurantId, userId, isActive: true } });
  if (!membership) {
    throw ApiError.notFound('Staff member not found');
  }
}

/** Self (or whoever is operating the page) clocking in for `userId` - creates
 * today's record if it doesn't exist yet, or re-opens it (clearing a stale
 * clockOutAt) if it does. Rejects with 409 if there is already an open
 * (clocked-in, not yet clocked-out) record for today. */
export async function clockIn(restaurantId: string, userId: string) {
  await requireActiveMembership(restaurantId, userId);
  const date = todayDateStr();
  const now = new Date();

  try {
    const existing = await AttendanceRecord.findOne({ where: { restaurantId, userId, date } });
    if (existing && existing.clockInAt && !existing.clockOutAt) {
      throw ApiError.conflict('Already clocked in today');
    }

    if (existing) {
      existing.clockInAt = now;
      existing.clockOutAt = null;
      existing.method = 'self';
      existing.markedByUserId = null;
      await existing.save();
      return toAttendanceShape(existing);
    }

    const record = await AttendanceRecord.create({
      restaurantId,
      userId,
      date,
      clockInAt: now,
      clockOutAt: null,
      method: 'self',
      markedByUserId: null,
    });
    return toAttendanceShape(record);
  } catch (err) {
    // A concurrent clock-in racing past the check above would hit the
    // (restaurant_id, user_id, date) unique constraint instead - surface it
    // as the same 409 rather than a raw 500.
    if (err instanceof UniqueConstraintError) {
      throw ApiError.conflict('Already clocked in today');
    }
    throw err;
  }
}

/** Clocking out for `userId` - rejects with 400 if there is no open
 * (clocked-in, not yet clocked-out) record for today to close. */
export async function clockOut(restaurantId: string, userId: string) {
  await requireActiveMembership(restaurantId, userId);
  const date = todayDateStr();

  const record = await AttendanceRecord.findOne({ where: { restaurantId, userId, date } });
  if (!record || !record.clockInAt || record.clockOutAt) {
    throw ApiError.badRequest('Not currently clocked in');
  }

  record.clockOutAt = new Date();
  record.method = 'self';
  await record.save();
  return toAttendanceShape(record);
}

/** Manager override: creates or updates `userId`'s record for `input.date`,
 * setting whichever of clockInAt/clockOutAt were supplied and leaving the
 * other untouched. Always stamps `method: 'manager_override'` and
 * `markedByUserId` - even when overriding a record that was originally
 * self-clocked - since this call is itself the override action. Membership
 * need not be active (correcting a now-departed staff member's historical
 * record is a legitimate use case), just a real member of this restaurant at
 * some point. */
export async function markAttendance(restaurantId: string, input: MarkAttendanceInput, markedByUserId: string) {
  const membership = await RestaurantUser.findOne({ where: { restaurantId, userId: input.userId } });
  if (!membership) {
    throw ApiError.notFound('Staff member not found');
  }

  let record = await AttendanceRecord.findOne({
    where: { restaurantId, userId: input.userId, date: input.date },
  });

  if (!record) {
    record = AttendanceRecord.build({ restaurantId, userId: input.userId, date: input.date });
  }

  if (input.clockInAt !== undefined) record.clockInAt = input.clockInAt;
  if (input.clockOutAt !== undefined) record.clockOutAt = input.clockOutAt;
  record.method = 'manager_override';
  record.markedByUserId = markedByUserId;

  await record.save();
  return toAttendanceShape(record);
}

/** CSV export of every attendance record in [from, to] (inclusive), one row
 * per record, ordered by date then staff name. */
export async function exportAttendanceCsv(restaurantId: string, from: string, to: string): Promise<string> {
  const records = await AttendanceRecord.findAll({
    where: { restaurantId, date: { [Op.between]: [from, to] } },
    include: [{ model: User, as: 'user' }],
    order: [['date', 'ASC']],
  });

  const rows = records
    .map((r) => ({ record: r, user: r.get('user') as User }))
    .sort((a, b) => (a.record.date === b.record.date ? a.user.name.localeCompare(b.user.name) : 0))
    .map(({ record, user }) => [
      user.name,
      record.date,
      record.clockInAt ? record.clockInAt.toISOString() : '',
      record.clockOutAt ? record.clockOutAt.toISOString() : '',
      computeHours(record.clockInAt, record.clockOutAt) ?? '',
      record.method,
    ]);

  return toCsv(['Staff Name', 'Date', 'Clock In', 'Clock Out', 'Hours', 'Method'], rows);
}
