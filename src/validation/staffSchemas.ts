import { z } from 'zod';
import { passwordSchema } from './authSchemas';

const uuidSchema = z.string().uuid('Must be a valid UUID');

export const restaurantIdParamSchema = z.object({
  id: uuidSchema,
});

export const staffUserIdParamSchema = restaurantIdParamSchema.extend({
  userId: uuidSchema,
});

// The platform's manageable SYSTEM roles - deliberately excludes 'owner' and
// 'customer': a restaurant should never be able to mint a second owner (or
// grant the end-customer role) through this endpoint. The person who
// registered/was provisioned as owner stays the only owner - ownership
// transfer is out of scope for this pass. Still used by
// services/customRoleService.ts (listAssignableRoles) to find the system-role
// half of "what can this restaurant assign".
export const MANAGEABLE_ROLE_NAMES = ['manager', 'cashier', 'kitchen_staff', 'waiter'] as const;
export type ManageableRoleName = (typeof MANAGEABLE_ROLE_NAMES)[number];

// `roleName` used to be a fixed enum of the 4 manageable system roles above.
// Now that a restaurant can create its own CUSTOM roles (see
// services/customRoleService.ts), any non-empty role name is syntactically
// valid here - 'owner' and 'customer' are still rejected at this schema
// level (so attempting either is a clean 400 "Validation failed", same as
// before, rather than a bespoke error path), and the REST of the validation -
// does this name actually resolve to a role available to this restaurant? -
// happens in restaurantService.ts, which is the only place that can see the
// restaurantId needed to check a custom role's scope.
const roleNameSchema = z
  .string()
  .trim()
  .min(1, 'Role is required')
  .max(50)
  .refine((name) => name !== 'owner' && name !== 'customer', {
    message: "Role must not be 'owner' or 'customer'",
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
