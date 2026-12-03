import { z } from 'zod';
import { passwordSchema } from './authSchemas';

const uuidSchema = z.string().uuid('Must be a valid UUID');

export const restaurantIdParamSchema = z.object({
  id: uuidSchema,
});

export const staffUserIdParamSchema = restaurantIdParamSchema.extend({
  userId: uuidSchema,
});

// Deliberately excludes 'owner' and 'customer': a restaurant should never be
// able to mint a second owner (or grant the end-customer role) through this
// endpoint. The person who registered/was provisioned as owner stays the only
// owner - ownership transfer is out of scope for this pass. Rejecting at the
// schema level (rather than special-casing 'owner' in the service) means an
// invalid roleName is a clean 400 "Validation failed", same as any other bad
// input, instead of a bespoke error path.
export const MANAGEABLE_ROLE_NAMES = ['manager', 'cashier', 'kitchen_staff', 'waiter'] as const;
export type ManageableRoleName = (typeof MANAGEABLE_ROLE_NAMES)[number];

const roleNameSchema = z.enum(MANAGEABLE_ROLE_NAMES, {
  errorMap: () => ({ message: `Role must be one of: ${MANAGEABLE_ROLE_NAMES.join(', ')}` }),
});

export const createStaffSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(150),
  email: z.string().trim().email('Enter a valid email address').max(255),
  password: passwordSchema,
  roleName: roleNameSchema,
});
export type CreateStaffInput = z.infer<typeof createStaffSchema>;

export const updateStaffSchema = z
  .object({
    roleName: roleNameSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => data.roleName !== undefined || data.isActive !== undefined, {
    message: 'Provide roleName and/or isActive to update',
  });
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
