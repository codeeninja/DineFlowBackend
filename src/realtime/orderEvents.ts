import { getIo, restaurantRoom, orderRoom } from './io';

// Thin emit helpers used by orderService.ts. Each is a safe no-op when no
// Socket.IO server is running (e.g. under the Supertest integration suite,
// which exercises `createApp()` directly without starting an HTTP/socket
// listener) - see `getIo()` in `realtime/io.ts`.

export function emitOrderCreated(restaurantId: string, order: unknown): void {
  const io = getIo();
  if (!io) return;
  io.to(restaurantRoom(restaurantId)).emit('order:created', order);
}

export function emitOrderStatusChanged(restaurantId: string, order: unknown): void {
  const io = getIo();
  if (!io) return;
  io.to(restaurantRoom(restaurantId)).emit('order:statusChanged', order);
  const orderId = (order as { id?: string })?.id;
  if (orderId) {
    io.to(orderRoom(orderId)).emit('order:statusChanged', order);
  }
}

export function emitOrderItemStatusChanged(restaurantId: string, orderId: string, item: unknown): void {
  const io = getIo();
  if (!io) return;
  const payload = { orderId, item };
  io.to(restaurantRoom(restaurantId)).emit('order:itemStatusChanged', payload);
  io.to(orderRoom(orderId)).emit('order:itemStatusChanged', payload);
}
