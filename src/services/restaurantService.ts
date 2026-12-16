import { Op } from 'sequelize';
import { sequelize, RestaurantUser, User, Role, Restaurant, Organization } from '../models';
import { ApiError } from '../utils/ApiError';
import { hashPassword } from '../utils/password';
import { createRestaurantAndOwner } from './authService';
import type { CreateRestaurantInput } from '../validation/platformSchemas';
import type { CreateStaffInput, UpdateStaffInput } from '../validation/staffSchemas';

/**
 * Resolves a role name to assign to staff within this restaurant. A name can
 * refer to either a manageable SYSTEM role (restaurantId: null, shared by
 * every restaurant - e.g. "waiter") or one of this restaurant's own CUSTOM
 * roles (restaurantId: this restaurant - see services/customRoleService.ts).
 * 'owner'/'customer' are already rejected at the schema level
 * (validation/staffSchemas.ts), so any system-scoped match here is
 * necessarily one of the 4 manageable ones.
 */
async function resolveAssignableRole(restaurantId: string, roleName: string): Promise<Role> {
  const role = await Role.findOne({
    where: {
      name: roleName,
      [Op.or]: [{ restaurantId: null }, { restaurantId }],
    },
  });
  if (!role) {
    throw ApiError.badRequest(`Role "${roleName}" does not exist or is not available to this restaurant`);
  }
  return role;
}

function toStaffMemberShape(membership: RestaurantUser, user: User, role: Role) {
  return {
    restaurantUserId: membership.id,
    isActive: membership.isActive,
    user: { id: user.id, name: user.name, email: user.email },
    role: { id: role.id, name: role.name },
    createdAt: membership.createdAt,
  };
}

export async function listStaff(restaurantId: string) {
  const memberships = await RestaurantUser.findAll({
    where: { restaurantId },
    include: [
      { model: User, as: 'user' },
      { model: Role, as: 'role' },
    ],
    order: [['createdAt', 'ASC']],
  });

  return memberships.map((m) => toStaffMemberShape(m, m.get('user') as User, m.get('role') as Role));
}

/**
 * Adds a brand-new staff member to this restaurant: creates a User + the
 * linking RestaurantUser row in one transaction, the same "create a user with
 * a role" shape as `authService.createRestaurantAndOwner` (which this does
 * NOT call, since that function also creates a Restaurant + Main Branch -
 * here the restaurant already exists). `roleName` is restricted by
 * `validation/staffSchemas.ts` to non-owner, non-customer roles, so a second
 * owner can never be minted through this path.
 *
 * Duplicate email handling: `users.email` is unique platform-wide (see
 * User.ts), and this codebase has no notion of one User belonging to more
 * than one Restaurant - RestaurantUser itself is uniquely indexed on
 * (restaurant_id, user_id), not keyed to allow a user to be re-attached
 * elsewhere, and no flow anywhere lets an existing account "join" a second
 * restaurant. So a pre-existing email - whether it belongs to this
 * restaurant or a completely different one - is rejected outright with a 409,
 * exactly like `authService.createRestaurantAndOwner`'s self-service/platform
 * registration conflict. Supporting multi-restaurant accounts would be a
 * genuine schema change, out of scope for this pass.
 */
export async function addStaffMember(restaurantId: string, input: CreateStaffInput) {
  const email = input.email.trim().toLowerCase();

  const restaurant = await Restaurant.findByPk(restaurantId);
  if (!restaurant) {
    throw ApiError.notFound('Restaurant not found');
  }

  const existingUser = await User.findOne({ where: { email } });
  if (existingUser) {
    throw ApiError.conflict('An account with this email already exists');
  }

  const role = await resolveAssignableRole(restaurantId, input.roleName);

  const passwordHash = await hashPassword(input.password);

  const { user, membership } = await sequelize.transaction(async (transaction) => {
    const user = await User.create(
      { name: input.name, email, passwordHash, isActive: true, isSuperAdmin: false },
      { transaction },
    );

    const membership = await RestaurantUser.create(
      { restaurantId, userId: user.id, roleId: role.id, isActive: true },
      { transaction },
    );

    return { user, membership };
  });

  return toStaffMemberShape(membership, user, role);
}

/**
 * Updates a staff member's role and/or active status. The owner can never be
 * deactivated or have their role changed through this endpoint (403) -
 * ownership transfer/demotion is out of scope for this pass, and allowing it
 * here would let a manager lock out (or demote) the one account guaranteed to
 * have full restaurant access. Deactivating a staff member takes effect
 * immediately: `loadRestaurantContext` only resolves a membership where
 * `isActive: true`, so their existing access token stops working on every
 * restaurant-scoped route on their very next request - no token revocation
 * needed, same mechanism as the Super Admin's restaurant-deactivate feature.
 */
export async function updateStaffMember(restaurantId: string, userId: string, input: UpdateStaffInput) {
  const membership = await RestaurantUser.findOne({
    where: { restaurantId, userId },
    include: [
      { model: User, as: 'user' },
      { model: Role, as: 'role' },
    ],
  });

  if (!membership) {
    throw ApiError.notFound('Staff member not found');
  }

  const currentRole = membership.get('role') as Role;
  if (currentRole.name === 'owner') {
    throw ApiError.forbidden('The restaurant owner cannot be deactivated or have their role changed here');
  }

  let role = currentRole;
  if (input.roleName && input.roleName !== currentRole.name) {
    const nextRole = await resolveAssignableRole(restaurantId, input.roleName);
    membership.roleId = nextRole.id;
    role = nextRole;
  }

  if (input.isActive !== undefined) {
    membership.isActive = input.isActive;
  }

  await membership.save();

  const user = membership.get('user') as User;
  return toStaffMemberShape(membership, user, role);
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
      // Additive: lets the existing Platform Dashboard show/group by
      // Organization without any breaking change to this response shape -
      // see client/src/pages/platform/PlatformDashboard.tsx and
      // client/src/pages/platform/OrganizationsPage.tsx.
      { model: Organization, as: 'organization' },
    ],
  });

  return restaurants.map((r) => {
    const memberships = (r.get('restaurantUsers') as RestaurantUser[]) ?? [];
    const ownerMembership = memberships.find((m) => (m.get('role') as Role | undefined)?.name === 'owner');
    const owner = ownerMembership ? (ownerMembership.get('user') as User | undefined) : undefined;
    const organization = r.get('organization') as Organization | undefined;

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
      organizationId: r.organizationId,
      organization: organization ? { id: organization.id, name: organization.name } : null,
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
      organizationId: restaurant.organizationId,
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
