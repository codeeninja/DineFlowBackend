import { RestaurantUser, User, Role, Restaurant } from '../models';

export async function listStaff(restaurantId: string) {
  const memberships = await RestaurantUser.findAll({
    where: { restaurantId },
    include: [
      { model: User, as: 'user' },
      { model: Role, as: 'role' },
    ],
    order: [['createdAt', 'ASC']],
  });

  return memberships.map((m) => {
    const user = m.get('user') as User;
    const role = m.get('role') as Role;
    return {
      restaurantUserId: m.id,
      isActive: m.isActive,
      user: { id: user.id, name: user.name, email: user.email },
      role: { id: role.id, name: role.name },
      createdAt: m.createdAt,
    };
  });
}

export async function listAllRestaurants() {
  const restaurants = await Restaurant.findAll({ order: [['createdAt', 'ASC']] });
  return restaurants.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    email: r.email,
    phone: r.phone,
    isActive: r.isActive,
    createdAt: r.createdAt,
  }));
}
