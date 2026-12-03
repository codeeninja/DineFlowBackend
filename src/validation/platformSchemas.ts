import { z } from 'zod';
import { passwordSchema } from './authSchemas';

// Super-admin-triggered restaurant provisioning (POST /api/platform/restaurants).
// Mirrors registerSchema's shape/strictness so a platform-created account is
// held to the same standard as a self-service one - the super admin types an
// initial password directly (no separate "generate and show once" flow exists
// yet elsewhere in this codebase to piggyback on; see platformController.ts).
export const createRestaurantSchema = z.object({
  restaurantName: z.string().trim().min(2, 'Restaurant name is required').max(150),
  ownerName: z.string().trim().min(2, 'Owner name is required').max(150),
  email: z.string().trim().email('Enter a valid email address').max(255),
  password: passwordSchema,
});
export type CreateRestaurantInput = z.infer<typeof createRestaurantSchema>;

export const updateRestaurantStatusSchema = z.object({
  isActive: z.boolean(),
});
export type UpdateRestaurantStatusInput = z.infer<typeof updateRestaurantStatusSchema>;
