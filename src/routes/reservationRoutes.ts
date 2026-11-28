import { Router } from 'express';
import * as reservationController from '../controllers/reservationController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody } from '../middleware/validate';
import { createReservationSchema, seatReservationSchema, updateReservationSchema } from '../validation/reservationSchemas';

const router = Router();

router.get(
  '/:id/reservations',
  authenticate,
  loadRestaurantContext,
  requirePermission('reservations.view'),
  reservationController.listReservations,
);

router.post(
  '/:id/reservations',
  authenticate,
  loadRestaurantContext,
  requirePermission('reservations.manage'),
  validateBody(createReservationSchema),
  reservationController.createReservation,
);

router.patch(
  '/:id/reservations/:reservationId',
  authenticate,
  loadRestaurantContext,
  requirePermission('reservations.manage'),
  validateBody(updateReservationSchema),
  reservationController.updateReservation,
);

router.post(
  '/:id/reservations/:reservationId/cancel',
  authenticate,
  loadRestaurantContext,
  requirePermission('reservations.manage'),
  reservationController.cancelReservation,
);

// Seating a guest is a front-of-house action - waiter/cashier (who hold
// `reservations.view`) can perform it, not just owner/manager.
router.post(
  '/:id/reservations/:reservationId/seat',
  authenticate,
  loadRestaurantContext,
  requirePermission('reservations.view'),
  validateBody(seatReservationSchema),
  reservationController.seatReservation,
);

export default router;
