import { z } from 'zod';
import { RESERVATION_STATUSES } from '../models/Reservation';

export const createReservationSchema = z.object({
  tableId: z.string().uuid().optional(),
  customerName: z.string().trim().min(1, 'Customer name is required').max(150),
  customerPhone: z.string().trim().min(3, 'Customer phone is required').max(30),
  partySize: z.number().int().min(1, 'Party size must be at least 1').max(100),
  reservationTime: z.coerce.date({ errorMap: () => ({ message: 'A valid reservationTime is required' }) }),
  durationMinutes: z.number().int().min(15).max(600).optional(),
  specialRequests: z.string().trim().max(2000).nullable().optional(),
});
export type CreateReservationInput = z.infer<typeof createReservationSchema>;

export const updateReservationSchema = z.object({
  tableId: z.string().uuid().nullable().optional(),
  customerName: z.string().trim().min(1).max(150).optional(),
  customerPhone: z.string().trim().min(3).max(30).optional(),
  partySize: z.number().int().min(1).max(100).optional(),
  reservationTime: z.coerce.date().optional(),
  durationMinutes: z.number().int().min(15).max(600).optional(),
  status: z.enum(RESERVATION_STATUSES).optional(),
  specialRequests: z.string().trim().max(2000).nullable().optional(),
});
export type UpdateReservationInput = z.infer<typeof updateReservationSchema>;

export const seatReservationSchema = z.object({
  tableId: z.string().uuid().optional(),
});
export type SeatReservationInput = z.infer<typeof seatReservationSchema>;
