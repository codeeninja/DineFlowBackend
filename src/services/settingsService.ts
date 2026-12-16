import { Transaction } from 'sequelize';
import { sequelize, Restaurant, RestaurantBranch, RestaurantPaymentMethod, LoyaltySettings } from '../models';
import { ApiError } from '../utils/ApiError';
import type {
  UpdateRestaurantProfileInput,
  UpdatePaymentMethodInput,
  CreateBranchInput,
  UpdateBranchInput,
  UpdateLoyaltySettingsInput,
} from '../validation/settingsSchemas';

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

function serializeProfile(restaurant: Restaurant) {
  return {
    id: restaurant.id,
    name: restaurant.name,
    slug: restaurant.slug,
    email: restaurant.email,
    phone: restaurant.phone,
    address: restaurant.address,
    logoUrl: restaurant.logoUrl,
    gstin: restaurant.gstin,
    defaultGstRate: restaurant.defaultGstRate,
    serviceChargePct: restaurant.serviceChargePct,
    isActive: restaurant.isActive,
    createdAt: restaurant.createdAt,
    updatedAt: restaurant.updatedAt,
  };
}

function serializePaymentMethod(row: RestaurantPaymentMethod) {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    method: row.method,
    isEnabled: row.isEnabled,
    displayOrder: row.displayOrder,
  };
}

function serializeLoyaltySettings(row: LoyaltySettings) {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    pointsEarningEnabled: row.pointsEarningEnabled,
    pointsPerRupee: row.pointsPerRupee,
    minOrderAmountToEarn: row.minOrderAmountToEarn,
    pointsRedemptionEnabled: row.pointsRedemptionEnabled,
    pointValueInRupees: row.pointValueInRupees,
    minPointsToRedeem: row.minPointsToRedeem,
    maxRedemptionPercentOfBill: row.maxRedemptionPercentOfBill,
    pointsExpiryEnabled: row.pointsExpiryEnabled,
    pointsExpiryDays: row.pointsExpiryDays,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function serializeBranch(branch: RestaurantBranch) {
  return {
    id: branch.id,
    restaurantId: branch.restaurantId,
    name: branch.name,
    address: branch.address,
    isMain: branch.isMain,
    createdAt: branch.createdAt,
    updatedAt: branch.updatedAt,
  };
}

/** `''` from an optional "clear this field" form input means "set to null". */
function normalizeOptionalString(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return value;
}

// ---------------------------------------------------------------------------
// Restaurant profile
// ---------------------------------------------------------------------------

async function findRestaurantOrThrow(restaurantId: string): Promise<Restaurant> {
  const restaurant = await Restaurant.findByPk(restaurantId);
  if (!restaurant) {
    throw ApiError.notFound('Restaurant not found');
  }
  return restaurant;
}

export async function getRestaurantProfile(restaurantId: string) {
  const restaurant = await findRestaurantOrThrow(restaurantId);
  return serializeProfile(restaurant);
}

/**
 * Updates the restaurant's own profile fields. Deliberately never touches
 * `slug` - see validation/settingsSchemas.ts's comment on
 * `updateRestaurantProfileSchema` for why that's out of scope for this pass.
 */
export async function updateRestaurantProfile(restaurantId: string, input: UpdateRestaurantProfileInput) {
  const restaurant = await findRestaurantOrThrow(restaurantId);

  if (input.name !== undefined) restaurant.name = input.name;
  if (input.address !== undefined) restaurant.address = normalizeOptionalString(input.address) ?? null;
  if (input.phone !== undefined) restaurant.phone = normalizeOptionalString(input.phone) ?? null;
  if (input.email !== undefined) restaurant.email = normalizeOptionalString(input.email) ?? null;
  if (input.logoUrl !== undefined) restaurant.logoUrl = normalizeOptionalString(input.logoUrl) ?? null;
  if (input.gstin !== undefined) restaurant.gstin = normalizeOptionalString(input.gstin) ?? null;
  if (input.defaultGstRate !== undefined) restaurant.defaultGstRate = input.defaultGstRate;
  // A `null`/omitted serviceChargePct is treated as "no service charge" (0),
  // same discipline as the column's own NOT NULL DEFAULT 0 - this value is
  // never left in an ambiguous null state once the column has been touched.
  if (input.serviceChargePct !== undefined) restaurant.serviceChargePct = input.serviceChargePct ?? 0;

  await restaurant.save();
  return serializeProfile(restaurant);
}

// ---------------------------------------------------------------------------
// Payment methods
// ---------------------------------------------------------------------------

export async function listPaymentMethods(restaurantId: string) {
  const rows = await RestaurantPaymentMethod.findAll({
    where: { restaurantId },
    order: [['displayOrder', 'ASC']],
  });
  return rows.map(serializePaymentMethod);
}

export async function updatePaymentMethod(
  restaurantId: string,
  paymentMethodId: string,
  input: UpdatePaymentMethodInput,
) {
  const row = await RestaurantPaymentMethod.findOne({ where: { id: paymentMethodId, restaurantId } });
  if (!row) {
    throw ApiError.notFound('Payment method not found');
  }

  if (input.isEnabled !== undefined) row.isEnabled = input.isEnabled;
  if (input.displayOrder !== undefined) row.displayOrder = input.displayOrder;

  await row.save();
  return serializePaymentMethod(row);
}

// ---------------------------------------------------------------------------
// Branches
// ---------------------------------------------------------------------------

export async function listBranches(restaurantId: string) {
  const branches = await RestaurantBranch.findAll({
    where: { restaurantId },
    order: [
      ['isMain', 'DESC'],
      ['createdAt', 'ASC'],
    ],
  });
  return branches.map(serializeBranch);
}

async function findBranchOrThrow(restaurantId: string, branchId: string, transaction?: Transaction): Promise<RestaurantBranch> {
  const branch = await RestaurantBranch.findOne({ where: { id: branchId, restaurantId }, transaction });
  if (!branch) {
    throw ApiError.notFound('Branch not found');
  }
  return branch;
}

/**
 * Promotes `branchId` to be the restaurant's one and only main branch:
 * demotes every branch (simplest correct way to guarantee no stale main
 * survives), then sets the target branch main - all inside the caller's
 * transaction, so no intermediate "zero main branches" state is ever
 * visible to another request.
 */
async function promoteBranchToMain(restaurantId: string, branchId: string, transaction: Transaction) {
  await RestaurantBranch.update({ isMain: false }, { where: { restaurantId }, transaction });
  await RestaurantBranch.update({ isMain: true }, { where: { id: branchId, restaurantId }, transaction });
}

export async function createBranch(restaurantId: string, input: CreateBranchInput) {
  return sequelize.transaction(async (transaction) => {
    const branch = await RestaurantBranch.create(
      {
        restaurantId,
        name: input.name,
        address: normalizeOptionalString(input.address) ?? null,
        isMain: false,
      },
      { transaction },
    );

    if (input.isMain === true) {
      await promoteBranchToMain(restaurantId, branch.id, transaction);
      await branch.reload({ transaction });
    }

    return serializeBranch(branch);
  });
}

export async function updateBranch(restaurantId: string, branchId: string, input: UpdateBranchInput) {
  return sequelize.transaction(async (transaction) => {
    const branch = await findBranchOrThrow(restaurantId, branchId, transaction);

    if (input.isMain === false && branch.isMain) {
      throw ApiError.badRequest(
        'Cannot unset the main branch directly. Set a different branch as main instead - exactly one branch must always be main.',
      );
    }

    if (input.name !== undefined) branch.name = input.name;
    if (input.address !== undefined) branch.address = normalizeOptionalString(input.address) ?? null;
    await branch.save({ transaction });

    if (input.isMain === true && !branch.isMain) {
      await promoteBranchToMain(restaurantId, branch.id, transaction);
      await branch.reload({ transaction });
    }

    return serializeBranch(branch);
  });
}

export async function deleteBranch(restaurantId: string, branchId: string): Promise<void> {
  await sequelize.transaction(async (transaction) => {
    const branch = await findBranchOrThrow(restaurantId, branchId, transaction);

    const totalBranches = await RestaurantBranch.count({ where: { restaurantId }, transaction });
    if (totalBranches <= 1) {
      throw ApiError.conflict('Cannot delete the only branch. A restaurant must always have at least one branch.');
    }

    if (branch.isMain) {
      throw ApiError.conflict(
        'Cannot delete the main branch. Set a different branch as main first, then delete this one.',
      );
    }

    await branch.destroy({ transaction });
  });
}

// ---------------------------------------------------------------------------
// Loyalty settings
// ---------------------------------------------------------------------------

/**
 * One row per restaurant, created lazily on first access with the column
 * defaults declared on the model (see models/LoyaltySettings.ts) - "upsert"
 * in the sense that GET and PATCH both guarantee a row exists rather than
 * 404ing a restaurant that's never touched the Loyalty settings tab before.
 * This is the same row server/src/services/loyaltyService.ts reads from
 * when computing accrual for an order.
 */
async function findOrCreateLoyaltySettings(
  restaurantId: string,
  transaction?: Transaction,
): Promise<LoyaltySettings> {
  const [row] = await LoyaltySettings.findOrCreate({
    where: { restaurantId },
    defaults: { restaurantId },
    transaction,
  });
  return row;
}

export async function getLoyaltySettings(restaurantId: string) {
  await findRestaurantOrThrow(restaurantId);
  const row = await findOrCreateLoyaltySettings(restaurantId);
  return serializeLoyaltySettings(row);
}

export async function updateLoyaltySettings(restaurantId: string, input: UpdateLoyaltySettingsInput) {
  await findRestaurantOrThrow(restaurantId);

  return sequelize.transaction(async (transaction) => {
    const row = await findOrCreateLoyaltySettings(restaurantId, transaction);

    if (input.pointsEarningEnabled !== undefined) row.pointsEarningEnabled = input.pointsEarningEnabled;
    if (input.pointsPerRupee !== undefined) row.pointsPerRupee = input.pointsPerRupee;
    if (input.minOrderAmountToEarn !== undefined) row.minOrderAmountToEarn = input.minOrderAmountToEarn;
    if (input.pointsRedemptionEnabled !== undefined) row.pointsRedemptionEnabled = input.pointsRedemptionEnabled;
    if (input.pointValueInRupees !== undefined) row.pointValueInRupees = input.pointValueInRupees;
    if (input.minPointsToRedeem !== undefined) row.minPointsToRedeem = input.minPointsToRedeem;
    if (input.maxRedemptionPercentOfBill !== undefined) {
      row.maxRedemptionPercentOfBill = input.maxRedemptionPercentOfBill;
    }
    if (input.pointsExpiryEnabled !== undefined) row.pointsExpiryEnabled = input.pointsExpiryEnabled;
    if (input.pointsExpiryDays !== undefined) row.pointsExpiryDays = input.pointsExpiryDays;

    await row.save({ transaction });
    return serializeLoyaltySettings(row);
  });
}
