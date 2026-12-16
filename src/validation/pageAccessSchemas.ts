import { z } from 'zod';
import { PAGE_KEYS } from '../constants/pageAccess';
import { restaurantIdParamSchema } from './staffSchemas';

export { restaurantIdParamSchema };

const uuidSchema = z.string().uuid('Must be a valid UUID');

export const rolePageAccessParamSchema = restaurantIdParamSchema.extend({
  roleId: uuidSchema,
});

export const userPageAccessParamSchema = restaurantIdParamSchema.extend({
  userId: uuidSchema,
});

export const pageAccessPatchBodySchema = z.object({
  pageKey: z.enum(PAGE_KEYS, { errorMap: () => ({ message: `pageKey must be one of: ${PAGE_KEYS.join(', ')}` }) }),
  isAllowed: z.boolean(),
});
export type PageAccessPatchInput = z.infer<typeof pageAccessPatchBodySchema>;
