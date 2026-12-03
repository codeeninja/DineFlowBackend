import { RestaurantUser, User, Role, Restaurant } from '../models';
import { ApiError } from '../utils/ApiError';
import { createRestaurantAndOwner } from './authService';
import type { CreateRestaurantInput } from '../validation/platformSchemas';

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
  const restaurants = await Restaurant.findAll({
    order: [['createdAt', 'ASC']],
    include: [
      {
        model: RestaurantUser,
        as: 'restaurantUsers',
        include: [
          { model: User, as: 'user' },
          { model: Role, as: 'role' },
        ],
      },
    ],
  });

  return restaurants.map((r) => {
    const memberships = (r.get('restaurantUsers') as RestaurantUser[]) ?? [];
    const ownerMembership = memberships.find((m) => (m.get('role') as Role | undefined)?.name === 'owner');
    const owner = ownerMembership ? (ownerMembership.get('user') as User | undefined) : undefined;

    return {
      id: r.id,
      name: r.name,
      slug: r.slug,
      email: r.email,
      phone: r.phone,
      isActive: r.isActive,
      createdAt: r.createdAt,
      owner: owner ? { id: owner.id, name: owner.name, email: owner.email } : null,
      staffCount: memberships.length,
    };
  });
}

/**
 * Super-admin-triggered equivalent of the public self-service registration
 * flow (`authService.registerRestaurantAndOwner`): creates a new Restaurant +
 * its first Owner User + RestaurantUser row in the same transaction, by
 * reusing `authService.createRestaurantAndOwner` rather than duplicating that
 * logic. Unlike self-service registration, this does NOT log the new owner
 * in - the super admin is provisioning an account on someone else's behalf,
 * not establishing their own session.
 */
export async function provisionRestaurant(input: CreateRestaurantInput) {
  const { user, restaurant } = await createRestaurantAndOwner(input);

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      email: restaurant.email,
      phone: restaurant.phone,
      isActive: restaurant.isActive,
      createdAt: restaurant.createdAt,
      owner: { id: user.id, name: user.name, email: user.email },
      staffCount: 1,
    },
  };
}

/** Activates/deactivates a restaurant. A deactivated restaurant's own staff
 * (owner included) are rejected by `loadRestaurantContext` on every
 * restaurant-scoped route - see server/src/middleware/restaurantContext.ts. */
export async function setRestaurantActive(id: string, isActive: boolean) {
  const restaurant = await Restaurant.findByPk(id);
  if (!restaurant) {
    throw ApiError.notFound('Restaurant not found');
  }

  restaurant.isActive = isActive;
  await restaurant.save();

  return {
    id: restaurant.id,
    name: restaurant.name,
    slug: restaurant.slug,
    email: restaurant.email,
    phone: restaurant.phone,
    isActive: restaurant.isActive,
    createdAt: restaurant.createdAt,
  };
}
