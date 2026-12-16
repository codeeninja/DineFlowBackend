import { z } from 'zod';

const uuidSchema = z.string().uuid('Must be a valid UUID');

export const restaurantIdParamSchema = z.object({
  id: uuidSchema,
});

export const customerIdParamSchema = restaurantIdParamSchema.extend({
  customerId: uuidSchema,
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

// Search by phone or name (partial match), restaurant-scoped - see
// customerService.ts's `searchCustomers`. `tier` and `minVisits` are extra
// CRM filters (see customerService.ts's `computeLoyaltyTier` and
// `customerIdsWithMinVisits`) - both derived at query time from existing
// data (loyaltyPoints / order count), never stored columns.
export const customerSearchQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(150).optional(),
  tier: z.enum(['bronze', 'silver', 'gold']).optional(),
  minVisits: z.coerce.number().int().min(1).max(100000).optional(),
});
export type CustomerSearchQuery = z.infer<typeof customerSearchQuerySchema>;

const phoneSchema = z.string().trim().min(5, 'A valid phone number is required').max(20);

export const createCustomerSchema = z.object({
  phone: phoneSchema,
  name: z.string().trim().min(1, 'Name is required').max(150),
  email: z.string().trim().email('Must be a valid email').max(255).optional().nullable(),
  preferences: z.record(z.unknown()).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = z.object({
  phone: phoneSchema.optional(),
  name: z.string().trim().min(1).max(150).optional(),
  email: z.string().trim().email('Must be a valid email').max(255).optional().nullable(),
  preferences: z.record(z.unknown()).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

export const createFeedbackSchema = z.object({
  orderId: z.string().uuid().optional().nullable(),
  rating: z.number().int().min(1, 'Rating must be between 1 and 5').max(5, 'Rating must be between 1 and 5'),
  comment: z.string().trim().max(2000).optional().nullable(),
});
export type CreateFeedbackInput = z.infer<typeof createFeedbackSchema>;
