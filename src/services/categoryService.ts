import { Category, MenuItem, sequelize } from '../models';
import { ApiError } from '../utils/ApiError';
import type {
  CreateCategoryInput,
  UpdateCategoryInput,
  DeleteCategoryQuery,
  ReorderCategoriesInput,
} from '../validation/menuSchemas';

function serializeCategory(category: Category, itemCount?: number) {
  return {
    id: category.id,
    restaurantId: category.restaurantId,
    name: category.name,
    description: category.description,
    displayOrder: category.displayOrder,
    isActive: category.isActive,
    itemCount,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  };
}

async function findOwnedCategory(restaurantId: string, categoryId: string): Promise<Category> {
  const category = await Category.findOne({ where: { id: categoryId, restaurantId } });
  if (!category) {
    throw ApiError.notFound('Category not found');
  }
  return category;
}

export async function listCategories(restaurantId: string) {
  const categories = await Category.findAll({
    where: { restaurantId },
    order: [
      ['displayOrder', 'ASC'],
      ['createdAt', 'ASC'],
    ],
  });

  const counts = await MenuItem.findAll({
    where: { restaurantId },
    attributes: ['categoryId', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
    group: ['category_id'],
    raw: true,
  });
  const countByCategoryId = new Map<string, number>(
    (counts as unknown as Array<{ categoryId: string; count: string }>).map((row) => [
      row.categoryId,
      Number(row.count),
    ]),
  );

  return categories.map((category) => serializeCategory(category, countByCategoryId.get(category.id) ?? 0));
}

export async function createCategory(restaurantId: string, input: CreateCategoryInput) {
  const existing = await Category.findOne({ where: { restaurantId, name: input.name } });
  if (existing) {
    throw ApiError.conflict('A category with this name already exists');
  }

  const category = await Category.create({
    restaurantId,
    name: input.name,
    description: input.description ?? null,
    displayOrder: input.displayOrder ?? 0,
    isActive: input.isActive ?? true,
  });

  return serializeCategory(category, 0);
}

export async function updateCategory(restaurantId: string, categoryId: string, input: UpdateCategoryInput) {
  const category = await findOwnedCategory(restaurantId, categoryId);

  if (input.name && input.name !== category.name) {
    const existing = await Category.findOne({ where: { restaurantId, name: input.name } });
    if (existing && existing.id !== categoryId) {
      throw ApiError.conflict('A category with this name already exists');
    }
  }

  if (input.name !== undefined) category.name = input.name;
  if (input.description !== undefined) category.description = input.description;
  if (input.displayOrder !== undefined) category.displayOrder = input.displayOrder;
  if (input.isActive !== undefined) category.isActive = input.isActive;

  await category.save();

  const itemCount = await MenuItem.count({ where: { categoryId: category.id } });
  return serializeCategory(category, itemCount);
}

export async function deleteCategory(restaurantId: string, categoryId: string, options: DeleteCategoryQuery) {
  const category = await findOwnedCategory(restaurantId, categoryId);
  const itemCount = await MenuItem.count({ where: { categoryId } });

  if (itemCount === 0) {
    await category.destroy();
    return;
  }

  if (options.reassignTo) {
    if (options.reassignTo === categoryId) {
      throw ApiError.badRequest('Cannot reassign a category to itself');
    }
    const target = await findOwnedCategory(restaurantId, options.reassignTo);

    await sequelize.transaction(async (transaction) => {
      await MenuItem.update(
        { categoryId: target.id },
        { where: { categoryId, restaurantId }, transaction },
      );
      await category.destroy({ transaction });
    });
    return;
  }

  if (options.force) {
    await sequelize.transaction(async (transaction) => {
      // MenuItemVariant/MenuItemAddon rows cascade-delete at the DB level
      // via their menu_item_id foreign key.
      await MenuItem.destroy({ where: { categoryId, restaurantId }, transaction });
      await category.destroy({ transaction });
    });
    return;
  }

  throw ApiError.conflict(
    `Category still has ${itemCount} menu item(s). Pass "force=true" to delete them too, or "reassignTo=<categoryId>" to move them first.`,
  );
}

export async function reorderCategories(restaurantId: string, input: ReorderCategoriesInput) {
  const ids = input.categories.map((c) => c.id);
  const owned = await Category.findAll({ where: { restaurantId, id: ids } });
  if (owned.length !== ids.length) {
    throw ApiError.badRequest('One or more categories do not belong to this restaurant');
  }

  await sequelize.transaction(async (transaction) => {
    for (const { id, displayOrder } of input.categories) {
      await Category.update({ displayOrder }, { where: { id, restaurantId }, transaction });
    }
  });

  return listCategories(restaurantId);
}
