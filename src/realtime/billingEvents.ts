import { getIo, restaurantRoom } from './io';

// Same safe-no-op-without-a-running-socket-server pattern as orderEvents.ts
// (see that file's comment) - exercised directly by the Supertest suite,
// which never starts a real Socket.IO server.

export function emitInvoiceGenerated(restaurantId: string, invoice: unknown): void {
  const io = getIo();
  if (!io) return;
  io.to(restaurantRoom(restaurantId)).emit('billing:invoiceGenerated', invoice);
}

export function emitPaymentRecorded(restaurantId: string, payment: unknown): void {
  const io = getIo();
  if (!io) return;
  io.to(restaurantRoom(restaurantId)).emit('billing:paymentRecorded', payment);
}

export function emitRefundProcessed(restaurantId: string, refund: unknown): void {
  const io = getIo();
  if (!io) return;
  io.to(restaurantRoom(restaurantId)).emit('billing:refundProcessed', refund);
}
