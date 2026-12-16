import { z } from 'zod';
import { MODULE_KEYS } from '../constants/moduleLicensing';

export const restaurantIdParamSchema = z.object({ id: z.string().uuid('Invalid restaurant id') });

const moduleKeySchema = z.enum(MODULE_KEYS);

// PATCH /api/platform/restaurants/:id/licenses - body is an array of
// per-module updates. Bounded to the fixed module count and de-duplicated by
// moduleKey so a payload can't repeat/flood the same key.
export const updateModuleLicensesSchema = z
  .array(
    z.object({
      moduleKey: moduleKeySchema,
      isEnabled: z.boolean(),
    }),
  )
  .min(1, 'At least one module update is required')
  .max(MODULE_KEYS.length)
  .refine((updates) => new Set(updates.map((u) => u.moduleKey)).size === updates.length, {
    message: 'Duplicate moduleKey in request body',
  });

export type UpdateModuleLicensesInput = z.infer<typeof updateModuleLicensesSchema>;
