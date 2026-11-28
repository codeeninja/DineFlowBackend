import { getIo, tableSessionRoom } from './io';

// Thin emit helpers for the group-ordering real-time room (one per
// TableSession, see io.ts's `tableSessionRoom`). Each is a safe no-op when
// no Socket.IO server is running (e.g. under the Supertest integration
// suite) - see `getIo()` in `realtime/io.ts`.

/** A new participant finished OTP verification and joined this table's group order. */
export function emitSessionParticipantJoined(tableSessionId: string, payload: unknown): void {
  const io = getIo();
  if (!io) return;
  io.to(tableSessionRoom(tableSessionId)).emit('session:participantJoined', payload);
}

/** Any participant (or staff) added an order to this table session - lets every device at the table see the shared cart/bill update live. */
export function emitSessionOrderAdded(tableSessionId: string, order: unknown): void {
  const io = getIo();
  if (!io) return;
  io.to(tableSessionRoom(tableSessionId)).emit('session:orderAdded', order);
}
