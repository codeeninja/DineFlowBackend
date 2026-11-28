import type { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { env } from '../config/env';
import { verifyAccessToken } from '../utils/jwt';
import { RestaurantUser, TableSessionParticipant } from '../models';
import { setIo, restaurantRoom, orderRoom, tableSessionRoom } from './io';

interface SocketData {
  restaurantId?: string;
  userId?: string;
}

function socketData(socket: Socket): SocketData {
  return socket.data as SocketData;
}

/**
 * Minimal real-time layer for Orders/KDS: one room per restaurant
 * (`restaurant:<id>`), used to broadcast `order:created` /
 * `order:statusChanged` / `order:itemStatusChanged` to every staff client of
 * that tenant, and one room per order (`order:<id>`), used by the
 * unauthenticated customer-facing order-status view.
 *
 * Staff auth model: the client sends its JWT access token (`auth.token`)
 * AND the restaurantId it wants to watch (`auth.restaurantId`) at handshake
 * time. The restaurantId is only ever used as a LOOKUP KEY, never trusted
 * for authorization by itself - exactly like `loadRestaurantContext` does
 * for HTTP routes, the server re-verifies there is a real, active
 * `RestaurantUser` membership row for (token's user id, claimed
 * restaurantId) before joining the room. A user can never join another
 * tenant's room just by claiming its id.
 *
 * Customer auth model: a customer connects with no token at all and asks to
 * join a single order's room by its (unguessable, random UUID) id - the same
 * security-by-unguessability trade-off this codebase already makes for a
 * table's `qrToken`. They only ever learn about their own order.
 */
export function initSocket(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: env.clientUrl,
      credentials: true,
    },
  });

  io.use(async (socket: Socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      const claimedRestaurantId = socket.handshake.auth?.restaurantId as string | undefined;

      if (!token && !claimedRestaurantId) {
        // Anonymous/public connection (customer order-status view). No room
        // is auto-joined; the client must explicitly subscribe to its own
        // order id via the `order:subscribe` event below.
        next();
        return;
      }

      if (!token || !claimedRestaurantId) {
        next(new Error('Both token and restaurantId are required for a staff connection'));
        return;
      }

      const payload = verifyAccessToken(token);
      const membership = await RestaurantUser.findOne({
        where: { restaurantId: claimedRestaurantId, userId: payload.sub, isActive: true },
      });
      if (!membership) {
        next(new Error('Not a member of this restaurant'));
        return;
      }

      socketData(socket).restaurantId = claimedRestaurantId;
      socketData(socket).userId = payload.sub;
      next();
    } catch {
      next(new Error('Invalid or expired access token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const restaurantId = socketData(socket).restaurantId;
    if (restaurantId) {
      socket.join(restaurantRoom(restaurantId));
    }

    // Public, unauthenticated subscription to a single order's room - used
    // by the customer-facing QR-order status view. `orderId` is just an
    // opaque room key here; nothing sensitive is validated or returned over
    // the socket itself (actual order data is still fetched over the public
    // REST endpoint).
    socket.on('order:subscribe', (payload: { orderId?: string }) => {
      if (payload?.orderId && typeof payload.orderId === 'string') {
        socket.join(orderRoom(payload.orderId));
      }
    });

    // Public, unauthenticated subscription to a table session's shared
    // group-order room - used by the customer-facing group-ordering flow so
    // every participant's device sees new orders/participants added live.
    // `tableSessionId` is only ever used as a LOOKUP KEY: the server
    // verifies a real, phone-verified TableSessionParticipant row exists for
    // (tableSessionId, participantToken) before joining the room - exactly
    // the same "claimed id is never trusted by itself" discipline the staff
    // connection above uses for restaurantId.
    socket.on('session:subscribe', async (payload: { tableSessionId?: string; participantToken?: string }) => {
      const { tableSessionId, participantToken } = payload ?? {};
      if (!tableSessionId || !participantToken) return;
      const participant = await TableSessionParticipant.findOne({
        where: { tableSessionId, participantToken },
      });
      if (participant && participant.phoneVerifiedAt) {
        socket.join(tableSessionRoom(tableSessionId));
      }
    });
  });

  setIo(io);
  return io;
}
