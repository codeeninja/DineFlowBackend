import { Ingredient, RecipeIngredient, PurchaseOrderItem, StockMovement, Supplier } from '../models';
import { ApiError } from '../utils/ApiError';
import type { CreateIngredientInput, UpdateIngredientInput } from '../validation/inventorySchemas';

const DEFAULT_INCLUDE = [{ model: Supplier, as: 'supplier' }];

export async function listIngredients(restaurantId: string) {
  return Ingredient.findAll({
    where: { restaurantId },
    include: DEFAULT_INCLUDE,
    order: [['name', 'ASC']],
  });
}

async function findIngredientOrThrow(restaurantId: string, ingredientId: string): Promise<Ingredient> {
  const ingredient = await Ingredient.findOne({
    where: { id: ingredientId, restaurantId },
    include: DEFAULT_INCLUDE,
  });
  if (!ingredient) {
    throw ApiError.notFound('Ingredient not found');
  }
  return ingredient;
}

export async function getIngredient(restaurantId: string, ingredientId: string) {
  return findIngredientOrThrow(restaurantId, ingredientId);
}

async function assertSupplierInRestaurant(restaurantId: string, supplierId: string | null | undefined) {
  if (!supplierId) return;
  const supplier = await Supplier.findOne({ where: { id: supplierId, restaurantId } });
  if (!supplier) {
    throw ApiError.badRequest('supplierId does not refer to a supplier in this restaurant');
  }
}

export async function createIngredient(restaurantId: string, input: CreateIngredientInput) {
  await assertSupplierInRestaurant(restaurantId, input.supplierId);

  const existing = await Ingredient.findOne({ where: { restaurantId, name: input.name } });
  if (existing) {
    throw ApiError.conflict(`An ingredient named "${input.name}" already exists for this restaurant`);
  }

  const ingredient = await Ingredient.create({
    restaurantId,
    name: input.name,
    unit: input.unit,
    currentStock: input.currentStock ?? 0,
    minStockLevel: input.minStockLevel ?? 0,
    costPerUnit: input.costPerUnit ?? null,
    supplierId: input.supplierId ?? null,
  });
  return findIngredientOrThrow(restaurantId, ingredient.id);
}

export async function updateIngredient(restaurantId: string, ingredientId: string, input: UpdateIngredientInput) {
  const ingredient = await findIngredientOrThrow(restaurantId, ingredientId);

  if (input.supplierId !== undefined) {
    await assertSupplierInRestaurant(restaurantId, input.supplierId);
    ingredient.supplierId = input.supplierId;
  }

  if (input.name !== undefined && input.name !== ingredient.name) {
    const existing = await Ingredient.findOne({ where: { restaurantId, name: input.name } });
    if (existing) {
      throw ApiError.conflict(`An ingredient named "${input.name}" already exists for this restaurant`);
    }
    ingredient.name = input.name;
  }

  if (input.unit !== undefined) ingredient.unit = input.unit;
  if (input.minStockLevel !== undefined) ingredient.minStockLevel = input.minStockLevel;
  if (input.costPerUnit !== undefined) ingredient.costPerUnit = input.costPerUnit;

  await ingredient.save();
  return findIngredientOrThrow(restaurantId, ingredient.id);
}

/**
 * Hard-delete is only allowed for an ingredient with no audit trail and no
 * recipe linkage yet (e.g. created by mistake). Anything with history is
 * kept forever - the point of the audit trail is that it can't be erased by
 * deleting its subject.
 */
export async function deleteIngredient(restaurantId: string, ingredientId: string): Promise<void> {
  const ingredient = await findIngredientOrThrow(restaurantId, ingredientId);

  const [recipeCount, poItemCount, movementCount] = await Promise.all([
    RecipeIngredient.count({ where: { ingredientId } }),
    PurchaseOrderItem.count({ where: { ingredientId } }),
    StockMovement.count({ where: { ingredientId } }),
  ]);
  if (recipeCount > 0 || poItemCount > 0 || movementCount > 0) {
    throw ApiError.conflict(
      'Cannot delete an ingredient that is used in a recipe, a purchase order, or has stock movement history. ' +
        'Remove those references first.',
    );
  }

  await ingredient.destroy();
}
