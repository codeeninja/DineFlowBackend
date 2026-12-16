import { z } from 'zod';
import { SHORT_LINK_TYPES } from '../models/ShortLink';

const uuidSchema = z.string().uuid('Must be a valid UUID');

// ---------------------------------------------------------------------------
// Param schemas
// ---------------------------------------------------------------------------

export const restaurantIdParamSchema = z.object({ id: uuidSchema });
export const linkIdParamSchema = restaurantIdParamSchema.extend({ linkId: uuidSchema });

// The public redirect's `:slug` param - deliberately loose (just a bounded
// string). Anything that isn't a real, active slug resolves to a 404 from
// shortLinkService.resolveSlugForRedirect, so there's no need to duplicate
// the stricter create-time format rules here.
export const slugParamSchema = z.object({ slug: z.string().trim().min(1).max(50) });

// ---------------------------------------------------------------------------
// Short links
// ---------------------------------------------------------------------------

export const shortLinkTypeSchema = z.enum(SHORT_LINK_TYPES);

// Lowercase alphanumeric + hyphens only (no leading/trailing/doubled hyphens)
// - keeps the resulting `/l/:slug` URL clean and unambiguous. Slugs are
// immutable once created (see updateShortLinkSchema below), so this is only
// ever validated at creation time.
export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Slug is required')
  .max(50)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Slug must be lowercase letters, numbers and hyphens only');

export const createShortLinkSchema = z.object({
  label: z.string().trim().min(1, 'Label is required').max(150),
  type: shortLinkTypeSchema,
  slug: slugSchema,
  destinationUrl: z.string().trim().url('Must be a valid URL').max(2000),
});
export type CreateShortLinkInput = z.infer<typeof createShortLinkSchema>;

// Slug is intentionally omitted - immutable once created (see the model's
// comment) to avoid breaking a link already printed/shared.
export const updateShortLinkSchema = z.object({
  label: z.string().trim().min(1, 'Label is required').max(150).optional(),
  destinationUrl: z.string().trim().url('Must be a valid URL').max(2000).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateShortLinkInput = z.infer<typeof updateShortLinkSchema>;
