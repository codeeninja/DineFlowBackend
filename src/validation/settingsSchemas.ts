import { z } from 'zod';
import { PAYMENT_METHODS } from '../models/Payment';

const uuidSchema = z.string().uuid('Must be a valid UUID');

// ---------------------------------------------------------------------------
// Param schemas
// ---------------------------------------------------------------------------

export const restaurantIdParamSchema = z.object({ id: uuidSchema });
export const paymentMethodIdParamSchema = restaurantIdParamSchema.extend({ paymentMethodId: uuidSchema });
export const branchIdParamSchema = restaurantIdParamSchema.extend({ branchId: uuidSchema });

// ---------------------------------------------------------------------------
// Restaurant profile
// ---------------------------------------------------------------------------

// Deliberately does NOT include `slug` - the public menu/QR-ordering flow and
// every shareable link are keyed off it (see publicMenuRoutes.ts /
// publicOrderRoutes.ts), so letting it be edited through this generic
// profile form risks silently breaking links a restaurant has already
// printed/shared. Zod strips any unknown key (no `.strict()` here), so a
// client-sent `slug` is silently ignored rather than rejected outright or
// applied - see settingsService.updateRestaurantProfile, which only ever
// reads the fields below off the parsed input.
export const updateRestaurantProfileSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150).optional(),
  address: z.string().trim().max(2000).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email('Must be a valid email').max(255).optional().nullable().or(z.literal('')),
  // "Paste a URL" convention, same as menu item images - no upload widget.
  logoUrl: z.string().trim().url('Must be a valid URL').max(500).optional().nullable().or(z.literal('')),
  gstin: z.string().trim().toUpperCase().max(15, 'GSTIN must be at most 15 characters').optional().nullable().or(z.literal('')),
  defaultGstRate: z.coerce.number().min(0).max(100).optional().nullable(),
  serviceChargePct: z.coerce.number().min(0).max(100).optional().nullable(),
});
export type UpdateRestaurantProfileInput = z.infer<typeof updateRestaurantProfileSchema>;

// ---------------------------------------------------------------------------
// Payment methods
// ---------------------------------------------------------------------------

export const updatePaymentMethodSchema = z
  .object({
    isEnabled: z.boolean().optional(),
    displayOrder: z.coerce.number().int().min(0).max(999).optional(),
  })
  .refine((data) => data.isEnabled !== undefined || data.displayOrder !== undefined, {
    message: 'At least one of isEnabled or displayOrder must be provided',
  });
export type UpdatePaymentMethodInput = z.infer<typeof updatePaymentMethodSchema>;

// Exported for completeness/documentation - matches the restaurant's own
// payment method enum (see models/Payment.ts); not directly used as a body
// schema since payment methods are provisioned automatically, never
// client-created.
export const paymentMethodEnum = z.enum(PAYMENT_METHODS);

// ---------------------------------------------------------------------------
// Branches
// ---------------------------------------------------------------------------

export const createBranchSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
  address: z.string().trim().max(2000).optional().nullable(),
  // Optional - a newly created branch is NOT main by default. Setting this
  // true promotes it to main (and demotes the current main branch) in the
  // same transaction - see settingsService.createBranch.
  isMain: z.boolean().optional(),
});
export type CreateBranchInput = z.infer<typeof createBranchSchema>;

// `isMain` may only ever be sent as `true` here (to promote this branch to
// main). Sending `false` to try to unset the CURRENT main branch directly is
// rejected by settingsService.updateBranch - the only way to change which
// branch is main is to promote a different one, which keeps "exactly one
// main branch" true at every step instead of allowing a transient zero-main
// state.
export const updateBranchSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  address: z.string().trim().max(2000).optional().nullable(),
  isMain: z.boolean().optional(),
});
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;

// ---------------------------------------------------------------------------
// Loyalty settings
// ---------------------------------------------------------------------------

// All fields optional (PATCH-style, same discipline as
// updateRestaurantProfileSchema above) - only the fields sent are changed,
// the rest keep whatever is already on the row. See
// server/src/services/settingsService.ts's `updateLoyaltySettings` and
// server/src/services/loyaltyService.ts, which is the actual consumer of
// `pointsEarningEnabled`/`pointsPerRupee`/`minOrderAmountToEarn` for order
// accrual. The redemption fields (`pointsRedemptionEnabled`,
// `pointValueInRupees`, `minPointsToRedeem`, `maxRedemptionPercentOfBill`)
// are persisted here for the settings UI, but DineFlow has no redemption
// code path yet - nothing currently reads them back.
export const updateLoyaltySettingsSchema = z.object({
  pointsEarningEnabled: z.boolean().optional(),
  pointsPerRupee: z.coerce.number().min(0, 'Must be 0 or more').max(1000).optional(),
  minOrderAmountToEarn: z.coerce.number().min(0, 'Must be 0 or more').max(1000000).optional(),
  pointsRedemptionEnabled: z.boolean().optional(),
  pointValueInRupees: z.coerce.number().min(0, 'Must be 0 or more').max(1000).optional(),
  minPointsToRedeem: z.coerce.number().int('Must be a whole number').min(0).max(1000000).optional(),
  maxRedemptionPercentOfBill: z.coerce.number().min(0).max(100, 'Must be at most 100%').optional(),
  pointsExpiryEnabled: z.boolean().optional(),
  pointsExpiryDays: z.coerce.number().int('Must be a whole number').min(1).max(3650).optional(),
});
export type UpdateLoyaltySettingsInput = z.infer<typeof updateLoyaltySettingsSchema>;
