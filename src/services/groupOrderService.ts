import crypto from 'crypto';
import { Op, Transaction } from 'sequelize';
import { sequelize, RestaurantTable, TableSession, TableSessionParticipant, OtpVerification } from '../models';
import type { OtpPurpose } from '../models/OtpVerification';
import { ApiError } from '../utils/ApiError';
import { hashOpaqueToken } from '../utils/tokens';
import { env } from '../config/env';
import { openSessionWithinTransaction } from './tableService';
import { listOrdersByTableSessionPublic } from './orderService';
import { emitSessionParticipantJoined } from '../realtime/sessionEvents';

/**
 * OTP-verified "Invite & Create Group" / "Join a Group Order" flow for
 * dine-in QR ordering (replaces the old single per-session `guestToken`
 * device-binding mechanism). A table's group order can have several
 * verified participants, each on their own device/phone, instead of only
 * the single device that happened to open the session.
 *
 * No real SMS provider is configured yet - `startOtp` below logs the
 * generated code to the console instead (`[sms:stub] ...`), mirroring the
 * `[email:stub] ...` pattern authService.ts's `requestPasswordReset` already
 * uses for password-reset emails. The code is still a real, randomly
 * generated secret hashed and checked exactly like a real OTP would be -
 * nothing here accepts an arbitrary "any code works" shortcut.
 */

const OTP_TTL_MS = env.otp.ttlMinutes * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = env.otp.resendCooldownSeconds * 1000;
const OTP_MAX_ATTEMPTS = env.otp.maxAttempts;

// Excludes visually-ambiguous characters (0/O, 1/I) so a spoken/typed group
// code is less error-prone.
const GROUP_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateOtpCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function generateGroupCodeCandidate(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += GROUP_CODE_CHARS[crypto.randomInt(0, GROUP_CODE_CHARS.length)];
  }
  return code;
}

/**
 * Picks a group code not currently in use by any OTHER active session.
 * Best-effort uniqueness check before the transaction (collisions are
 * astronomically unlikely across a ~2.1bn-combination space) - the partial
 * unique index `table_sessions_active_group_code` is the real backstop, and
 * a genuine collision surfaces as a clear 409 the caller can retry.
 */
async function pickUniqueGroupCode(): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = generateGroupCodeCandidate();
    const existing = await TableSession.findOne({ where: { groupCode: candidate, status: 'active' } });
    if (!existing) return candidate;
  }
  throw ApiError.internal('Could not allocate a group code right now. Please try again.');
}

async function findTableByQrToken(qrToken: string): Promise<RestaurantTable> {
  const table = await RestaurantTable.findOne({ where: { qrToken } });
  if (!table) {
    throw ApiError.notFound('Table not found');
  }
  return table;
}

function serializeParticipant(p: TableSessionParticipant) {
  return { id: p.id, name: p.name, isGroupOwner: p.isGroupOwner };
}

/**
 * Non-PII summary of a table's active group order for the public landing
 * page (GET /api/public/tables/:qrToken) - participant COUNT only, never
 * other participants' names/phones. If `participantToken` matches one of
 * this session's own verified participants, that participant's own (safe)
 * info is also returned so the client can skip straight past
 * create/join-group UI.
 */
export async function getActiveSessionSummary(tableId: string, participantToken?: string) {
  const session = await TableSession.findOne({ where: { tableId, status: 'active' } });
  if (!session) {
    return { activeSession: null as null, yourParticipant: null as null };
  }

  const participants = await TableSessionParticipant.findAll({
    where: { tableSessionId: session.id, phoneVerifiedAt: { [Op.ne]: null } },
  });

  const mine = participantToken ? participants.find((p) => p.participantToken === participantToken) : undefined;

  return {
    activeSession: { tableSessionId: session.id, participantCount: participants.length },
    yourParticipant: mine ? serializeParticipant(mine) : null,
  };
}

// ---------------------------------------------------------------------------
// Quick order: the default, frictionless path - scan and order immediately,
// no name/phone/OTP required. Verification here is simply having scanned
// this table's own physical QR code (the original guestToken trust model),
// not a phone OTP. "Invite & Create Group" (above) remains available as an
// OPTIONAL upgrade for a party that wants to formally add other phones.
// ---------------------------------------------------------------------------

async function attemptQuickJoinOrStart(table: RestaurantTable, participantName: string) {
  return sequelize.transaction(async (transaction) => {
    // Locking a WHERE clause that matches zero rows locks nothing (there's no
    // row yet to hold a lock on) - so on a genuinely free table, this check
    // alone does NOT stop two concurrent requests from both seeing "no
    // active session" and both racing into the "open a new one" branch.
    // openSessionWithinTransaction below is what actually serializes that
    // race (it locks the TABLE row itself, which always exists) - the loser
    // of that race throws here, and the caller (quickJoinOrStart) catches
    // that specific conflict and retries as a join instead of failing.
    const existingActive = await TableSession.findOne({
      where: { tableId: table.id, status: 'active' },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });

    let session: TableSession;
    let isNewSession: boolean;

    if (existingActive) {
      session = existingActive;
      isNewSession = false;
    } else {
      const groupCode = await pickUniqueGroupCode();
      const { session: openedSession } = await openSessionWithinTransaction(
        transaction,
        table.restaurantId,
        table.id,
        null,
        groupCode,
      );
      session = openedSession;
      isNewSession = true;
    }

    const token = crypto.randomBytes(24).toString('base64url');
    const participant = await TableSessionParticipant.create(
      {
        tableSessionId: session.id,
        name: participantName,
        phone: null,
        phoneVerifiedAt: new Date(),
        participantToken: token,
        isGroupOwner: isNewSession,
      },
      { transaction },
    );

    return { session, participant, participantToken: token, isNewSession };
  });
}

/**
 * Opens a brand-new session (if the table is free) or joins the table's
 * existing active session (if someone's already ordering) - either way,
 * instantly, with no OTP. See attemptQuickJoinOrStart for the concurrency
 * note: the loser of a "both scanned a free table at the same instant" race
 * gets a conflict from the table-row lock, which is caught here and retried
 * ONCE as a join (by then the winner's session is committed and visible),
 * rather than surfacing that internal race as a user-facing error.
 */
export async function quickJoinOrStart(qrToken: string, name?: string) {
  const table = await findTableByQrToken(qrToken);
  if (table.status === 'out_of_service') {
    throw ApiError.conflict('This table is currently out of service. Please ask staff for help.');
  }

  const participantName = name?.trim() || 'Guest';

  let result;
  try {
    result = await attemptQuickJoinOrStart(table, participantName);
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 409) {
      result = await attemptQuickJoinOrStart(table, participantName);
    } else {
      throw err;
    }
  }

  if (!result.isNewSession) {
    const participantCount = await TableSessionParticipant.count({
      where: { tableSessionId: result.session.id, phoneVerifiedAt: { [Op.ne]: null } },
    });
    emitSessionParticipantJoined(result.session.id, {
      participant: serializeParticipant(result.participant),
      participantCount,
    });
  }

  return {
    tableSessionId: result.session.id,
    groupCode: result.session.groupCode,
    participantToken: result.participantToken,
    participant: serializeParticipant(result.participant),
    isNewSession: result.isNewSession,
  };
}

// ---------------------------------------------------------------------------
// OTP issue/verify core
// ---------------------------------------------------------------------------

async function startOtp(
  tableId: string,
  tableSessionId: string | null,
  name: string,
  phone: string,
  purpose: OtpPurpose,
): Promise<{ otpRequestId: string; expiresInSeconds: number; resendCooldownSeconds: number }> {
  const normalizedPhone = phone.trim();

  const existing = await OtpVerification.findOne({
    where: { tableId, phone: normalizedPhone, purpose, consumedAt: { [Op.is]: null } },
    order: [['createdAt', 'DESC']],
  });

  const now = Date.now();
  if (existing && now - existing.lastSentAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existing.lastSentAt.getTime())) / 1000);
    throw ApiError.conflict(`Please wait ${waitSeconds}s before requesting another code.`);
  }

  const code = generateOtpCode();
  const codeHash = hashOpaqueToken(code);
  const expiresAt = new Date(now + OTP_TTL_MS);

  let row: OtpVerification;
  if (existing) {
    existing.name = name.trim();
    existing.codeHash = codeHash;
    existing.expiresAt = expiresAt;
    existing.attempts = 0;
    existing.lastSentAt = new Date();
    existing.tableSessionId = tableSessionId;
    row = await existing.save();
  } else {
    row = await OtpVerification.create({
      tableId,
      tableSessionId,
      name: name.trim(),
      phone: normalizedPhone,
      purpose,
      codeHash,
      expiresAt,
      attempts: 0,
      lastSentAt: new Date(),
      consumedAt: null,
    });
  }

  // No real SMS provider is configured yet - see the module doc comment
  // above. This is where a real provider (Twilio, MSG91, etc.) would be
  // wired up before shipping to production.
  // eslint-disable-next-line no-console
  console.log(
    `[sms:stub] Would send OTP ${code} to ${normalizedPhone} for table ${tableId} ` +
      `(${purpose}, expires in ${Math.round(OTP_TTL_MS / 60000)}m). otpRequestId=${row.id}`,
  );

  return {
    otpRequestId: row.id,
    expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
    resendCooldownSeconds: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
  };
}

async function consumeOtp(
  otpRequestId: string,
  code: string,
  tableId: string,
  purpose: OtpPurpose,
): Promise<OtpVerification> {
  const row = await OtpVerification.findOne({ where: { id: otpRequestId, tableId, purpose } });
  if (!row || row.consumedAt) {
    throw ApiError.badRequest('Invalid or already-used verification request. Please request a new code.');
  }
  if (row.expiresAt.getTime() < Date.now()) {
    throw ApiError.badRequest('This code has expired. Please request a new one.');
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    throw ApiError.conflict('Too many incorrect attempts. Please request a new code.');
  }

  const matches = hashOpaqueToken(code.trim()) === row.codeHash;
  if (!matches) {
    row.attempts += 1;
    await row.save();
    throw ApiError.badRequest('Incorrect verification code');
  }

  row.consumedAt = new Date();
  await row.save();
  return row;
}

// ---------------------------------------------------------------------------
// Create group ("Invite & Create Group")
// ---------------------------------------------------------------------------

export async function startCreateGroup(qrToken: string, name: string, phone: string) {
  const table = await findTableByQrToken(qrToken);
  if (table.status === 'out_of_service') {
    throw ApiError.conflict('This table is currently out of service. Please ask staff for help.');
  }

  const existingActive = await TableSession.findOne({ where: { tableId: table.id, status: 'active' } });
  if (existingActive) {
    // Server-side enforcement of "table's occupied" - the client should
    // already be routing to the join flow instead, but this is checked
    // again (not just trusted from the client) exactly like
    // tableService/publicOrderService enforce every other table-state rule.
    throw ApiError.conflict('This table already has an order in progress. Please join the existing group instead.');
  }

  return startOtp(table.id, null, name, phone, 'create_group');
}

export async function verifyCreateGroup(qrToken: string, otpRequestId: string, code: string) {
  const table = await findTableByQrToken(qrToken);
  const row = await consumeOtp(otpRequestId, code, table.id, 'create_group');
  const groupCode = await pickUniqueGroupCode();

  const { session, participant, participantToken } = await sequelize.transaction(async (transaction) => {
    // openSessionWithinTransaction locks the table row FOR UPDATE and
    // re-checks "no active session yet" INSIDE the transaction - this is
    // the actual concurrency guard: if two near-simultaneous create-group
    // verifications race, only the first to commit wins; the second sees
    // the table already occupied and throws here, so exactly one becomes
    // the group owner.
    const { session: openedSession } = await openSessionWithinTransaction(
      transaction,
      table.restaurantId,
      table.id,
      null,
      groupCode,
    );

    const token = crypto.randomBytes(24).toString('base64url');
    const createdParticipant = await TableSessionParticipant.create(
      {
        tableSessionId: openedSession.id,
        name: row.name,
        phone: row.phone,
        phoneVerifiedAt: new Date(),
        participantToken: token,
        isGroupOwner: true,
      },
      { transaction },
    );

    return { session: openedSession, participant: createdParticipant, participantToken: token };
  });

  return {
    tableSessionId: session.id,
    groupCode: session.groupCode,
    participantToken,
    participant: serializeParticipant(participant),
  };
}

// ---------------------------------------------------------------------------
// Join group ("Join a Group Order")
// ---------------------------------------------------------------------------

export async function startJoinGroup(qrToken: string, name: string, phone: string, groupCode?: string) {
  const table = await findTableByQrToken(qrToken);
  if (table.status === 'out_of_service') {
    throw ApiError.conflict('This table is currently out of service. Please ask staff for help.');
  }

  const session = await TableSession.findOne({ where: { tableId: table.id, status: 'active' } });
  if (!session) {
    throw ApiError.conflict('This table does not have an active group order yet. Start a new one instead.');
  }

  if (groupCode && session.groupCode !== groupCode.trim().toUpperCase()) {
    throw ApiError.badRequest("That group code doesn't match this table's current order.");
  }

  return startOtp(table.id, session.id, name, phone, 'join_group');
}

export async function verifyJoinGroup(qrToken: string, otpRequestId: string, code: string) {
  const table = await findTableByQrToken(qrToken);
  const row = await consumeOtp(otpRequestId, code, table.id, 'join_group');

  const { session, participant, participantToken } = await sequelize.transaction(async (transaction) => {
    const activeSession = await TableSession.findOne({
      where: { id: row.tableSessionId ?? '', tableId: table.id, status: 'active' },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!activeSession) {
      throw ApiError.conflict('This group order has since closed. Please start a new one.');
    }

    const token = crypto.randomBytes(24).toString('base64url');
    const createdParticipant = await TableSessionParticipant.create(
      {
        tableSessionId: activeSession.id,
        name: row.name,
        phone: row.phone,
        phoneVerifiedAt: new Date(),
        participantToken: token,
        isGroupOwner: false,
      },
      { transaction },
    );

    return { session: activeSession, participant: createdParticipant, participantToken: token };
  });

  const participantCount = await TableSessionParticipant.count({
    where: { tableSessionId: session.id, phoneVerifiedAt: { [Op.ne]: null } },
  });

  emitSessionParticipantJoined(session.id, {
    participant: serializeParticipant(participant),
    participantCount,
  });

  return {
    tableSessionId: session.id,
    groupCode: session.groupCode,
    participantToken,
    participant: serializeParticipant(participant),
  };
}

/**
 * Resolves a bearer `participantToken` to a verified participant of
 * `tableSessionId` - shared by publicOrderService (order placement) and
 * realtime/socket.ts (room join). Returns null rather than throwing so each
 * caller can shape its own error.
 */
export async function findVerifiedParticipant(
  tableSessionId: string,
  participantToken: string,
): Promise<TableSessionParticipant | null> {
  const participant = await TableSessionParticipant.findOne({
    where: { tableSessionId, participantToken },
  });
  if (!participant || !participant.phoneVerifiedAt) return null;
  return participant;
}

/**
 * Full participant roster (names + who's the group owner only - NEVER phone
 * numbers) for the "X people at this table" live group view. Gated behind
 * the requester's OWN valid `participantToken` (not public), same as order
 * placement and the socket room join - only someone who has already
 * completed OTP verification for THIS table's group can see who else is in it.
 */
export async function getParticipantRoster(qrToken: string, participantToken: string) {
  const table = await findTableByQrToken(qrToken);
  const session = await TableSession.findOne({ where: { tableId: table.id, status: 'active' } });
  if (!session) {
    throw ApiError.notFound('No active group order for this table.');
  }

  const requester = await findVerifiedParticipant(session.id, participantToken);
  if (!requester) {
    throw ApiError.unauthorized("Could not verify your device for this table's group order.");
  }

  const participants = await TableSessionParticipant.findAll({
    where: { tableSessionId: session.id, phoneVerifiedAt: { [Op.ne]: null } },
    order: [['createdAt', 'ASC']],
  });

  return {
    tableSessionId: session.id,
    groupCode: session.groupCode,
    participants: participants.map(serializeParticipant),
  };
}

/**
 * Every order placed so far at this table's active session, oldest first -
 * fixes a real bug: placing a second/third order used to make the customer's
 * app forget about every earlier one (it only ever tracked the single most
 * recently placed order id). Gated by the same own-verified-participantToken
 * check as `getParticipantRoster` above - a customer can see every order on
 * THEIR table's group, never another table's.
 */
export async function getSessionOrders(qrToken: string, participantToken: string) {
  const table = await findTableByQrToken(qrToken);
  const session = await TableSession.findOne({ where: { tableId: table.id, status: 'active' } });
  if (!session) {
    throw ApiError.notFound('No active group order for this table.');
  }

  const requester = await findVerifiedParticipant(session.id, participantToken);
  if (!requester) {
    throw ApiError.unauthorized("Could not verify your device for this table's group order.");
  }

  const orders = await listOrdersByTableSessionPublic(session.id);
  return { tableSessionId: session.id, orders };
}
