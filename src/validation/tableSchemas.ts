import { z } from 'zod';
import { TABLE_STATUSES } from '../models/RestaurantTable';

export const createFloorSchema = z.object({
  name: z.string().trim().min(1, 'Floor name is required').max(100),
  displayOrder: z.number().int().min(0).optional(),
});
export type CreateFloorInput = z.infer<typeof createFloorSchema>;

export const updateFloorSchema = z.object({
  name: z.string().trim().min(1, 'Floor name is required').max(100).optional(),
  displayOrder: z.number().int().min(0).optional(),
});
export type UpdateFloorInput = z.infer<typeof updateFloorSchema>;

export const createTableSchema = z.object({
  floorId: z.string().uuid('A valid floorId is required'),
  tableNumber: z.string().trim().min(1, 'Table number is required').max(50),
  capacity: z.number().int().min(1, 'Capacity must be at least 1').max(100),
});
export type CreateTableInput = z.infer<typeof createTableSchema>;

export const updateTableSchema = z.object({
  floorId: z.string().uuid().optional(),
  tableNumber: z.string().trim().min(1).max(50).optional(),
  capacity: z.number().int().min(1).max(100).optional(),
});
export type UpdateTableInput = z.infer<typeof updateTableSchema>;

export const updateTableStatusSchema = z.object({
  status: z.enum(TABLE_STATUSES),
});
export type UpdateTableStatusInput = z.infer<typeof updateTableStatusSchema>;

export const openTableSessionSchema = z.object({}).optional();
