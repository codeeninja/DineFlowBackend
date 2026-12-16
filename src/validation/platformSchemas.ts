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
  // Optional: attaches the new restaurant to an EXISTING Organization (one
  // company/brand owning multiple restaurants). Omitted (the default),
  // authService.createRestaurantAndOwner auto-creates a new
  // single-restaurant Organization instead - same "every new restaurant is
  // its own thing" behavior as before this field existed. This field is
  // intentionally platform-only: the public self-signup flow
  // (registerSchema, POST /api/auth/register) has no equivalent field and is
  // unaffected by it.
  organizationId: z.string().uuid('Invalid organization id').optional(),
});
export type CreateRestaurantInput = z.infer<typeof createRestaurantSchema>;

export const updateRestaurantStatusSchema = z.object({
  isActive: z.boolean(),
});
export type UpdateRestaurantStatusInput = z.infer<typeof updateRestaurantStatusSchema>;

// Super-admin-triggered Organization management
// (POST/GET/PATCH /api/platform/organizations). `code` is a short,
// human-readable identifier (e.g. "PFH001") - immutable once set (see
// organizationService.ts), so updateOrganizationSchema deliberately never
// accepts it.
const organizationCodeSchema = z
  .string()
  .trim()
  .min(2, 'Organization code is required')
  .max(20, 'Organization code must be 20 characters or fewer')
  .regex(/^[A-Za-z0-9-]+$/, 'Use only letters, numbers and hyphens');

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, 'Organization name is required').max(150),
  code: organizationCodeSchema,
  contactEmail: z.string().trim().email('Enter a valid email address').max(255).optional().nullable(),
  contactPhone: z.string().trim().max(30).optional().nullable(),
  country: z.string().trim().min(1).max(100).optional(),
});
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2, 'Organization name is required').max(150).optional(),
    contactEmail: z.string().trim().email('Enter a valid email address').max(255).optional().nullable(),
    contactPhone: z.string().trim().max(30).optional().nullable(),
    country: z.string().trim().min(1).max(100).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'Provide at least one field to update' });
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
