import { Op } from 'sequelize';
import { Category, MenuItem, MenuItemAddon, MenuItemVariant } from '../models';
import { ApiError } from '../utils/ApiError';
import { callGroqChatCompletion } from './aiService';
import type {
  CreateMenuItemInput,
  UpdateMenuItemInput,
  MenuItemListQuery,
  CreateVariantInput,
  UpdateVariantInput,
  CreateAddonInput,
  UpdateAddonInput,
  GenerateMenuDescriptionInput,
} from '../validation/menuSchemas';

function serializeVariant(variant: MenuItemVariant) {
  return {
    id: variant.id,
    menuItemId: variant.menuItemId,
    name: variant.name,
    priceDelta: variant.priceDelta,
    isDefault: variant.isDefault,
    createdAt: variant.createdAt,
    updatedAt: variant.updatedAt,
  };
}

function serializeAddon(addon: MenuItemAddon) {
  return {
    id: addon.id,
    menuItemId: addon.menuItemId,
    name: addon.name,
    price: addon.price,
    isAvailable: addon.isAvailable,
    createdAt: addon.createdAt,
    updatedAt: addon.updatedAt,
  };
}

function serializeMenuItem(item: MenuItem) {
  const category = item.get('category') as Category | undefined;
  const variants = (item.get('variants') as MenuItemVariant[] | undefined) ?? [];
  const addons = (item.get('addons') as MenuItemAddon[] | undefined) ?? [];

  return {
    id: item.id,
    restaurantId: item.restaurantId,
    categoryId: item.categoryId,
    category: category ? { id: category.id, name: category.name } : undefined,
    name: item.name,
    description: item.description,
    basePrice: item.basePrice,
    imageUrl: item.imageUrl,
    gstRate: item.gstRate,
    isVegetarian: item.isVegetarian,
    isVegan: item.isVegan,
    isAvailable: item.isAvailable,
    allergens: item.allergens,
    prepTimeMinutes: item.prepTimeMinutes,
    isBestseller: item.isBestseller,
    dineInAvailable: item.dineInAvailable,
    takeawayAvailable: item.takeawayAvailable,
    deliveryAvailable: item.deliveryAvailable,
    displayOrder: item.displayOrder,
    variants: variants.map(serializeVariant),
    addons: addons.map(serializeAddon),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

const DEFAULT_INCLUDE = [
  { model: Category, as: 'category', attributes: ['id', 'name'] },
  { model: MenuItemVariant, as: 'variants' },
  { model: MenuItemAddon, as: 'addons' },
];

async function findOwnedMenuItem(restaurantId: string, itemId: string): Promise<MenuItem> {
  const item = await MenuItem.findOne({
    where: { id: itemId, restaurantId },
    include: DEFAULT_INCLUDE,
  });
  if (!item) {
    throw ApiError.notFound('Menu item not found');
  }
  return item;
}

async function assertCategoryBelongsToRestaurant(restaurantId: string, categoryId: string): Promise<void> {
  const category = await Category.findOne({ where: { id: categoryId, restaurantId } });
  if (!category) {
    throw ApiError.badRequest('categoryId does not belong to this restaurant');
  }
}

function normalizeImageUrl(imageUrl: string | null | undefined): string | null | undefined {
  if (imageUrl === '') return null;
  return imageUrl;
}

export async function listMenuItems(restaurantId: string, query: MenuItemListQuery) {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 50;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const where: any = { restaurantId };
  if (query.categoryId) where.categoryId = query.categoryId;
  if (query.isAvailable !== undefined) where.isAvailable = query.isAvailable;
  if (query.search) {
    where[Op.or] = [
      { name: { [Op.iLike]: `%${query.search}%` } },
      { description: { [Op.iLike]: `%${query.search}%` } },
    ];
  }

  const { rows, count } = await MenuItem.findAndCountAll({
    where,
    include: DEFAULT_INCLUDE,
    order: [
      ['displayOrder', 'ASC'],
      ['createdAt', 'ASC'],
    ],
    limit: pageSize,
    offset: (page - 1) * pageSize,
    distinct: true,
  });

  return {
    items: rows.map(serializeMenuItem),
    page,
    pageSize,
    total: count,
  };
}

export async function getMenuItem(restaurantId: string, itemId: string) {
  const item = await findOwnedMenuItem(restaurantId, itemId);
  return serializeMenuItem(item);
}

export async function createMenuItem(restaurantId: string, input: CreateMenuItemInput) {
  await assertCategoryBelongsToRestaurant(restaurantId, input.categoryId);

  const created = await MenuItem.create({
    restaurantId,
    categoryId: input.categoryId,
    name: input.name,
    description: input.description ?? null,
    basePrice: input.basePrice,
    imageUrl: normalizeImageUrl(input.imageUrl) ?? null,
    gstRate: input.gstRate ?? 0,
    isVegetarian: input.isVegetarian ?? false,
    isVegan: input.isVegan ?? false,
    isAvailable: input.isAvailable ?? true,
    allergens: input.allergens ?? [],
    prepTimeMinutes: input.prepTimeMinutes ?? null,
    isBestseller: input.isBestseller ?? false,
    dineInAvailable: input.dineInAvailable ?? true,
    takeawayAvailable: input.takeawayAvailable ?? true,
    deliveryAvailable: input.deliveryAvailable ?? true,
    displayOrder: input.displayOrder ?? 0,
  });

  return getMenuItem(restaurantId, created.id);
}

export async function updateMenuItem(restaurantId: string, itemId: string, input: UpdateMenuItemInput) {
  const item = await findOwnedMenuItem(restaurantId, itemId);

  if (input.categoryId && input.categoryId !== item.categoryId) {
    await assertCategoryBelongsToRestaurant(restaurantId, input.categoryId);
    item.categoryId = input.categoryId;
  }

  if (input.name !== undefined) item.name = input.name;
  if (input.description !== undefined) item.description = input.description;
  if (input.basePrice !== undefined) item.basePrice = input.basePrice;
  if (input.imageUrl !== undefined) item.imageUrl = normalizeImageUrl(input.imageUrl) ?? null;
  if (input.gstRate !== undefined) item.gstRate = input.gstRate;
  if (input.isVegetarian !== undefined) item.isVegetarian = input.isVegetarian;
  if (input.isVegan !== undefined) item.isVegan = input.isVegan;
  if (input.allergens !== undefined) item.allergens = input.allergens;
  if (input.prepTimeMinutes !== undefined) item.prepTimeMinutes = input.prepTimeMinutes;
  if (input.isBestseller !== undefined) item.isBestseller = input.isBestseller;
  if (input.dineInAvailable !== undefined) item.dineInAvailable = input.dineInAvailable;
  if (input.takeawayAvailable !== undefined) item.takeawayAvailable = input.takeawayAvailable;
  if (input.deliveryAvailable !== undefined) item.deliveryAvailable = input.deliveryAvailable;
  if (input.displayOrder !== undefined) item.displayOrder = input.displayOrder;

  if (input.isAvailable !== undefined) {
    // TODO(Orders module): once Order/OrderItem exist, block setting
    // isAvailable=false while this item is an ingredient of an in-progress
    // (not yet completed/cancelled) order, rather than allowing it silently.
    item.isAvailable = input.isAvailable;
  }

  await item.save();
  return getMenuItem(restaurantId, item.id);
}

export async function setMenuItemAvailability(restaurantId: string, itemId: string, isAvailable: boolean) {
  const item = await findOwnedMenuItem(restaurantId, itemId);
  // TODO(Orders module): same future check as updateMenuItem - see above.
  item.isAvailable = isAvailable;
  await item.save();
  return getMenuItem(restaurantId, item.id);
}

export async function deleteMenuItem(restaurantId: string, itemId: string) {
  const item = await findOwnedMenuItem(restaurantId, itemId);
  // Variants/addons cascade-delete at the DB level via menu_item_id FK.
  await item.destroy();
}

// ---------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------

export async function addVariant(restaurantId: string, itemId: string, input: CreateVariantInput) {
  await findOwnedMenuItem(restaurantId, itemId);
  const variant = await MenuItemVariant.create({
    menuItemId: itemId,
    name: input.name,
    priceDelta: input.priceDelta,
    isDefault: input.isDefault ?? false,
  });
  return serializeVariant(variant);
}

async function findOwnedVariant(restaurantId: string, itemId: string, variantId: string): Promise<MenuItemVariant> {
  await findOwnedMenuItem(restaurantId, itemId);
  const variant = await MenuItemVariant.findOne({ where: { id: variantId, menuItemId: itemId } });
  if (!variant) {
    throw ApiError.notFound('Variant not found');
  }
  return variant;
}

export async function updateVariant(
  restaurantId: string,
  itemId: string,
  variantId: string,
  input: UpdateVariantInput,
) {
  const variant = await findOwnedVariant(restaurantId, itemId, variantId);
  if (input.name !== undefined) variant.name = input.name;
  if (input.priceDelta !== undefined) variant.priceDelta = input.priceDelta;
  if (input.isDefault !== undefined) variant.isDefault = input.isDefault;
  await variant.save();
  return serializeVariant(variant);
}

export async function removeVariant(restaurantId: string, itemId: string, variantId: string) {
  const variant = await findOwnedVariant(restaurantId, itemId, variantId);
  await variant.destroy();
}

// ---------------------------------------------------------------------------
// Addons
// ---------------------------------------------------------------------------

export async function addAddon(restaurantId: string, itemId: string, input: CreateAddonInput) {
  await findOwnedMenuItem(restaurantId, itemId);
  const addon = await MenuItemAddon.create({
    menuItemId: itemId,
    name: input.name,
    price: input.price,
    isAvailable: input.isAvailable ?? true,
  });
  return serializeAddon(addon);
}

async function findOwnedAddon(restaurantId: string, itemId: string, addonId: string): Promise<MenuItemAddon> {
  await findOwnedMenuItem(restaurantId, itemId);
  const addon = await MenuItemAddon.findOne({ where: { id: addonId, menuItemId: itemId } });
  if (!addon) {
    throw ApiError.notFound('Addon not found');
  }
  return addon;
}

export async function updateAddon(restaurantId: string, itemId: string, addonId: string, input: UpdateAddonInput) {
  const addon = await findOwnedAddon(restaurantId, itemId, addonId);
  if (input.name !== undefined) addon.name = input.name;
  if (input.price !== undefined) addon.price = input.price;
  if (input.isAvailable !== undefined) addon.isAvailable = input.isAvailable;
  await addon.save();
  return serializeAddon(addon);
}

export async function removeAddon(restaurantId: string, itemId: string, addonId: string) {
  const addon = await findOwnedAddon(restaurantId, itemId, addonId);
  await addon.destroy();
}

// ---------------------------------------------------------------------------
// AI-assisted description drafting (menu.manage, staff-facing). Standalone -
// takes the raw name/category/notes typed into the form rather than an
// existing item's id - so it works from the CREATE dialog too, before the
// item is ever saved. "AI drafts, human approves": this ONLY returns text
// for the staff member to review/edit in the form; nothing is saved here.
// `restaurantId` isn't used in the prompt itself (no per-tenant tone/style
// configured yet) but is still accepted/validated by the route, same as
// every other menu.manage endpoint, so permission scoping stays consistent.
// ---------------------------------------------------------------------------
export async function generateMenuItemDescription(
  _restaurantId: string,
  input: GenerateMenuDescriptionInput,
): Promise<string | null> {
  const { name, category, notes } = input;

  const prompt = [
    'Write a concise, appetizing 1-2 sentence menu description for this restaurant dish.',
    `Dish name: ${name}`,
    category ? `Category: ${category}` : undefined,
    notes ? `Ingredients/notes from staff: ${notes}` : undefined,
    'Respond with ONLY the description text - no quotes, no preamble, no markdown, no <think> tags.',
  ]
    .filter(Boolean)
    .join('\n');

  const raw = await callGroqChatCompletion([
    {
      role: 'system',
      content:
        'You are a menu copywriter for a restaurant point-of-sale system. You write short, appetizing menu ' +
        'descriptions. Respond with plain text only.',
    },
    { role: 'user', content: prompt },
  ]);

  if (!raw) return null;

  // Defensive cleanup - some models wrap the answer in quotes despite the
  // instruction not to.
  const cleaned = raw.trim().replace(/^["']+|["']+$/g, '').trim();
  return cleaned || null;
}
