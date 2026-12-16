import { Restaurant, RestaurantModuleLicense } from '../models';
import { ApiError } from '../utils/ApiError';
import { MODULE_DEFINITIONS, MODULE_KEYS, ModuleKey } from '../constants/moduleLicensing';
import type { UpdateModuleLicensesInput } from '../validation/moduleLicensingSchemas';

/**
 * Whether `moduleKey` is enabled for `restaurantId`. Absence of a row means
 * enabled (see server/src/models/RestaurantModuleLicense.ts) - this is the
 * one helper other services/routes call to gate a feature behind licensing.
 * It does not check that the restaurant exists; callers already resolve the
 * restaurant (e.g. via loadRestaurantContext) before reaching this point.
 */
export async function isModuleEnabled(restaurantId: string, moduleKey: ModuleKey): Promise<boolean> {
  const row = await RestaurantModuleLicense.findOne({ where: { restaurantId, moduleKey } });
  return row ? row.isEnabled : true;
}

async function findRestaurantOrThrow(restaurantId: string): Promise<Restaurant> {
  const restaurant = await Restaurant.findByPk(restaurantId);
  if (!restaurant) {
    throw ApiError.notFound('Restaurant not found');
  }
  return restaurant;
}

/**
 * Every module key, with its enabled/disabled state for this restaurant
 * (defaulting a missing row to enabled) plus its human-readable label and
 * description - used by the platform superadmin UI's "Modules & Licensing"
 * section.
 */
export async function listModuleLicenses(restaurantId: string) {
  await findRestaurantOrThrow(restaurantId);

  const rows = await RestaurantModuleLicense.findAll({ where: { restaurantId } });
  const disabled = new Set(rows.filter((row) => !row.isEnabled).map((row) => row.moduleKey));

  return {
    restaurantId,
    modules: MODULE_KEYS.map((moduleKey) => ({
      moduleKey,
      label: MODULE_DEFINITIONS[moduleKey].label,
      description: MODULE_DEFINITIONS[moduleKey].description,
      isEnabled: !disabled.has(moduleKey),
    })),
  };
}

/**
 * Bulk-applies `{ moduleKey, isEnabled }` updates for a restaurant. Upserts
 * one row per module key on the (restaurant_id, module_key) unique
 * constraint, then returns the full, current module list (same shape as
 * `listModuleLicenses`) so the client can refresh its view from one response.
 */
export async function bulkUpdateModuleLicenses(restaurantId: string, updates: UpdateModuleLicensesInput) {
  await findRestaurantOrThrow(restaurantId);

  await Promise.all(
    updates.map(({ moduleKey, isEnabled }) =>
      RestaurantModuleLicense.upsert({ restaurantId, moduleKey, isEnabled }),
    ),
  );

  return listModuleLicenses(restaurantId);
}
