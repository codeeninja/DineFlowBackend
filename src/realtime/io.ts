import type { Server } from 'socket.io';

// Holds the single Socket.IO server instance once `initSocket` (see
// `realtime/socket.ts`) has run. Services import `getIo()` rather than the
// Server directly to avoid a circular import between `index.ts` (which owns
// the HTTP server) and the service layer, and so that emitting an event is a
// safe no-op in contexts where no real-time server is running at all (e.g.
// the Supertest integration tests, which call `createApp()` directly without
// ever starting an HTTP/socket listener).
let ioInstance: Server | null = null;

export function setIo(io: Server): void {
  ioInstance = io;
}

export function getIo(): Server | null {
  return ioInstance;
}

export function restaurantRoom(restaurantId: string): string {
  return `restaurant:${restaurantId}`;
}

export function orderRoom(orderId: string): string {
  return `order:${orderId}`;
}
