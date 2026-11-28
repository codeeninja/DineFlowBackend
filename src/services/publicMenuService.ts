import { Category, MenuItem, MenuItemAddon, MenuItemVariant, Restaurant } from '../models';
import { ApiError } from '../utils/ApiError';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findActiveRestaurant(slugOrId: string): Promise<Restaurant> {
  const restaurant = UUID_RE.test(slugOrId)
    ? await Restaurant.findByPk(slugOrId)
    : await Restaurant.findOne({ where: { slug: slugOrId } });

  if (!restaurant || !restaurant.isActive) {
    throw ApiError.notFound('Restaurant not found');
  }
  return restaurant;
}

/**
 * Public, unauthenticated, restaurant-scoped menu tree: only active
 * categories and available menu items are included. This is the endpoint the
 * future QR-ordering flow (customer-facing, no login) will read from.
 */
export async function getPublicMenu(slugOrId: string) {
  const restaurant = await findActiveRestaurant(slugOrId);

  const categories = await Category.findAll({
    where: { restaurantId: restaurant.id, isActive: true },
    order: [
      ['displayOrder', 'ASC'],
      ['createdAt', 'ASC'],
    ],
    include: [
      {
        model: MenuItem,
        as: 'menuItems',
        required: false,
        where: { isAvailable: true },
        include: [
          { model: MenuItemVariant, as: 'variants' },
          { model: MenuItemAddon, as: 'addons', required: false, where: { isAvailable: true } },
        ],
      },
    ],
  });

  return {
    restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug },
    categories: categories.map((category) => {
      const items = (category.get('menuItems') as MenuItem[] | undefined) ?? [];
      return {
        id: category.id,
        name: category.name,
        description: category.description,
        displayOrder: category.displayOrder,
        items: items
          .slice()
          .sort((a, b) => a.displayOrder - b.displayOrder)
          .map((item) => {
            const variants = (item.get('variants') as MenuItemVariant[] | undefined) ?? [];
            const addons = (item.get('addons') as MenuItemAddon[] | undefined) ?? [];
            return {
              id: item.id,
              name: item.name,
              description: item.description,
              basePrice: item.basePrice,
              imageUrl: item.imageUrl,
              gstRate: item.gstRate,
              isVegetarian: item.isVegetarian,
              isVegan: item.isVegan,
              allergens: item.allergens,
              prepTimeMinutes: item.prepTimeMinutes,
              isBestseller: item.isBestseller,
              dineInAvailable: item.dineInAvailable,
              takeawayAvailable: item.takeawayAvailable,
              deliveryAvailable: item.deliveryAvailable,
              displayOrder: item.displayOrder,
              variants: variants.map((v) => ({
                id: v.id,
                name: v.name,
                priceDelta: v.priceDelta,
                isDefault: v.isDefault,
              })),
              addons: addons.map((a) => ({ id: a.id, name: a.name, price: a.price })),
            };
          }),
      };
    }),
  };
}
