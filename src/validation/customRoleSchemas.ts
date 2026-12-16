import { z } from 'zod';

const uuidSchema = z.string().uuid('Must be a valid UUID');

export const restaurantIdParamSchema = z.object({
  id: uuidSchema,
});

export const customRoleIdParamSchema = restaurantIdParamSchema.extend({
  roleId: uuidSchema,
});

const roleNameSchema = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(50, 'Name must be at most 50 characters');

const roleDescriptionSchema = z.string().trim().max(255).nullable().optional();

const permissionIdsSchema = z
  .array(uuidSchema)
  .min(1, 'Select at least one permission')
  .refine((ids) => new Set(ids).size === ids.length, 'Duplicate permission ids are not allowed');

export const createCustomRoleSchema = z.object({
  name: roleNameSchema,
  description: roleDescriptionSchema,
  permissionIds: permissionIdsSchema,
});
export type CreateCustomRoleInput = z.infer<typeof createCustomRoleSchema>;

export const updateCustomRoleSchema = z
  .object({
    name: roleNameSchema.optional(),
    description: roleDescriptionSchema,
    permissionIds: z.array(uuidSchema).refine((ids) => new Set(ids).size === ids.length, 'Duplicate permission ids are not allowed').optional(),
  })
  .refine(
    (data) => data.name !== undefined || data.description !== undefined || data.permissionIds !== undefined,
    { message: 'Provide at least one of name, description or permissionIds to update' },
  );
export type UpdateCustomRoleInput = z.infer<typeof updateCustomRoleSchema>;
