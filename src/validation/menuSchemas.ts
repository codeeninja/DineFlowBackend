import { z } from 'zod';

const uuidSchema = z.string().uuid('Must be a valid UUID');

export const restaurantIdParamSchema = z.object({
  id: uuidSchema,
});

export const categoryIdParamSchema = restaurantIdParamSchema.extend({
  categoryId: uuidSchema,
});

export const menuItemIdParamSchema = restaurantIdParamSchema.extend({
  itemId: uuidSchema,
});

export const variantIdParamSchema = menuItemIdParamSchema.extend({
  variantId: uuidSchema,
});

export const addonIdParamSchema = menuItemIdParamSchema.extend({
  addonId: uuidSchema,
});

export const publicMenuParamSchema = z.object({
  slugOrId: z.string().trim().min(1, 'Restaurant identifier is required'),
});

// AI upsell suggestion (see services/aiService.ts + publicMenuService.suggestAddon).
// Only names/categories are sent - never full item objects - since the
// server already has the full real menu to validate the AI's pick against.
export const suggestAddonSchema = z.object({
  cartItems: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(150),
        category: z.string().trim().max(150).optional(),
      }),
    )
    .min(1, 'cartItems must not be empty')
    .max(50),
});
export type SuggestAddonInput = z.infer<typeof suggestAddonSchema>;

// AI voice-order parsing (see services/aiService.ts + publicMenuService.parseVoiceOrder).
export const parseVoiceOrderSchema = z.object({
  transcript: z.string().trim().min(1, 'Transcript is required').max(2000),
});
export type ParseVoiceOrderInput = z.infer<typeof parseVoiceOrderSchema>;

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
  description: z.string().trim().max(1000).optional().nullable(),
  displayOrder: z.coerce.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = createCategorySchema.partial();
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

export const deleteCategoryQuerySchema = z.object({
  force: z.coerce.boolean().optional(),
  reassignTo: uuidSchema.optional(),
});
export type DeleteCategoryQuery = z.infer<typeof deleteCategoryQuerySchema>;

export const reorderCategoriesSchema = z.object({
  categories: z
    .array(z.object({ id: uuidSchema, displayOrder: z.coerce.number().int().min(0) }))
    .min(1, 'At least one category is required'),
});
export type ReorderCategoriesInput = z.infer<typeof reorderCategoriesSchema>;

// ---------------------------------------------------------------------------
// Menu items
// ---------------------------------------------------------------------------

const moneySchema = z.coerce.number().min(0, 'Must be zero or greater').max(999999.99);

export const createMenuItemSchema = z.object({
  categoryId: uuidSchema,
  name: z.string().trim().min(1, 'Name is required').max(150),
  description: z.string().trim().max(2000).optional().nullable(),
  basePrice: moneySchema,
  imageUrl: z.string().trim().url('Must be a valid URL').max(2048).optional().nullable().or(z.literal('')),
  gstRate: z.coerce.number().min(0).max(100).optional(),
  isVegetarian: z.boolean().optional(),
  isVegan: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  allergens: z.array(z.string().trim().min(1).max(50)).max(50).optional(),
  prepTimeMinutes: z.coerce.number().int().min(0).max(1440).optional().nullable(),
  isBestseller: z.boolean().optional(),
  dineInAvailable: z.boolean().optional(),
  takeawayAvailable: z.boolean().optional(),
  deliveryAvailable: z.boolean().optional(),
  displayOrder: z.coerce.number().int().min(0).optional(),
});
export type CreateMenuItemInput = z.infer<typeof createMenuItemSchema>;

export const updateMenuItemSchema = createMenuItemSchema.partial();
export type UpdateMenuItemInput = z.infer<typeof updateMenuItemSchema>;

export const setAvailabilitySchema = z.object({
  isAvailable: z.boolean(),
});
export type SetAvailabilityInput = z.infer<typeof setAvailabilitySchema>;

// AI-assisted description drafting (see services/aiService.ts +
// menuItemService.generateMenuItemDescription). Standalone - not tied to an
// existing item's id - so it can be used from the CREATE dialog too, before
// the item exists.
export const generateMenuDescriptionSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
  category: z.string().trim().max(150).optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type GenerateMenuDescriptionInput = z.infer<typeof generateMenuDescriptionSchema>;

export const menuItemListQuerySchema = z.object({
  categoryId: uuidSchema.optional(),
  search: z.string().trim().max(150).optional(),
  isAvailable: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});
export type MenuItemListQuery = z.infer<typeof menuItemListQuerySchema>;

// ---------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------

export const createVariantSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  priceDelta: z.coerce.number().min(-999999.99).max(999999.99),
  isDefault: z.boolean().optional(),
});
export type CreateVariantInput = z.infer<typeof createVariantSchema>;

export const updateVariantSchema = createVariantSchema.partial();
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;

// ---------------------------------------------------------------------------
// Addons
// ---------------------------------------------------------------------------

export const createAddonSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  price: moneySchema,
  isAvailable: z.boolean().optional(),
});
export type CreateAddonInput = z.infer<typeof createAddonSchema>;

export const updateAddonSchema = createAddonSchema.partial();
export type UpdateAddonInput = z.infer<typeof updateAddonSchema>;
