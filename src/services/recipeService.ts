import { sequelize, MenuItem, Ingredient, RecipeIngredient } from '../models';
import { ApiError } from '../utils/ApiError';
import type { SetRecipeInput } from '../validation/inventorySchemas';

async function assertMenuItemInRestaurant(restaurantId: string, menuItemId: string): Promise<MenuItem> {
  const menuItem = await MenuItem.findOne({ where: { id: menuItemId, restaurantId } });
  if (!menuItem) {
    throw ApiError.notFound('Menu item not found in this restaurant');
  }
  return menuItem;
}

export async function getRecipe(restaurantId: string, menuItemId: string) {
  await assertMenuItemInRestaurant(restaurantId, menuItemId);
  return RecipeIngredient.findAll({
    where: { menuItemId },
    include: [{ model: Ingredient, as: 'ingredient' }],
    order: [['createdAt', 'ASC']],
  });
}

/**
 * Replaces a menu item's full set of recipe lines in one transaction
 * (simplest correct semantics for a small per-item line list - no partial
 * patch endpoint needed). Every `ingredientId` must belong to this
 * restaurant, and v1 has no unit-conversion system: a line's `unit` must
 * match its ingredient's own `unit` EXACTLY, or the whole request is
 * rejected (400) before anything is written.
 */
export async function setRecipe(restaurantId: string, menuItemId: string, input: SetRecipeInput) {
  await assertMenuItemInRestaurant(restaurantId, menuItemId);

  const ingredientIds = [...new Set(input.lines.map((l) => l.ingredientId))];
  const ingredients = await Ingredient.findAll({ where: { restaurantId, id: ingredientIds } });
  const ingredientById = new Map(ingredients.map((i) => [i.id, i]));

  for (const line of input.lines) {
    const ingredient = ingredientById.get(line.ingredientId);
    if (!ingredient) {
      throw ApiError.badRequest(`Ingredient ${line.ingredientId} does not belong to this restaurant`);
    }
    if (ingredient.unit !== line.unit) {
      throw ApiError.badRequest(
        `Unit mismatch for ingredient "${ingredient.name}": recipe line specifies "${line.unit}" but the ` +
          `ingredient is tracked in "${ingredient.unit}". v1 has no unit conversion - use the ingredient's own unit.`,
      );
    }
  }

  const duplicateIds = ingredientIds.length !== input.lines.length;
  if (duplicateIds) {
    throw ApiError.badRequest('Each ingredient may only appear once in a recipe');
  }

  await sequelize.transaction(async (transaction) => {
    await RecipeIngredient.destroy({ where: { menuItemId }, transaction });
    for (const line of input.lines) {
      await RecipeIngredient.create(
        {
          menuItemId,
          ingredientId: line.ingredientId,
          quantityRequired: line.quantityRequired,
          unit: line.unit,
        },
        { transaction },
      );
    }
  });

  return getRecipe(restaurantId, menuItemId);
}
