import { Op } from 'sequelize';
import { Role, RestaurantUser, RolePageAccess, UserPageAccessOverride } from '../models';
import { PAGE_KEYS, PageKey, PAGE_DEFINITIONS, isPageAllowedByDefault } from '../constants/pageAccess';
import { ApiError } from '../utils/ApiError';

export type PageAccessMap = Record<PageKey, boolean>;

/**
 * Resolves the full page-access map for one user in one restaurant, applying
 * the 3-tier priority order (see server/src/constants/pageAccess.ts):
 *   1. UserPageAccessOverride (restaurant, user, page) - highest priority
 *   2. RolePageAccess (restaurant, role, page)
 *   3. The static default (mirrors client/src/components/layout/navConfig.ts)
 */
export async function resolvePageAccessMap(
  restaurantId: string,
  userId: string,
  roleId: string,
  roleName: string,
): Promise<PageAccessMap> {
  const [userOverrides, roleOverrides] = await Promise.all([
    UserPageAccessOverride.findAll({ where: { restaurantId, userId } }),
    RolePageAccess.findAll({ where: { restaurantId, roleId } }),
  ]);

  const userOverrideByPage = new Map(userOverrides.map((o) => [o.pageKey, o.isAllowed]));
  const roleOverrideByPage = new Map(roleOverrides.map((o) => [o.pageKey, o.isAllowed]));

  const result = {} as PageAccessMap;
  for (const pageKey of PAGE_KEYS) {
    if (userOverrideByPage.has(pageKey)) {
      result[pageKey] = userOverrideByPage.get(pageKey)!;
    } else if (roleOverrideByPage.has(pageKey)) {
      result[pageKey] = roleOverrideByPage.get(pageKey)!;
    } else {
      result[pageKey] = isPageAllowedByDefault(pageKey, roleName);
    }
  }
  return result;
}

/** Single-page version of resolvePageAccessMap - the `canAccessPage` helper
 * other routes can wire in later (see pageAccessController.ts's `/me`
 * endpoint for the one real consumer in this pass). */
export async function canAccessPage(
  restaurantId: string,
  userId: string,
  roleId: string,
  roleName: string,
  pageKey: PageKey,
): Promise<boolean> {
  const [userOverride, roleOverride] = await Promise.all([
    UserPageAccessOverride.findOne({ where: { restaurantId, userId, pageKey } }),
    RolePageAccess.findOne({ where: { restaurantId, roleId, pageKey } }),
  ]);
  if (userOverride) return userOverride.isAllowed;
  if (roleOverride) return roleOverride.isAllowed;
  return isPageAllowedByDefault(pageKey, roleName);
}

export interface RoleMatrixRow {
  roleId: string;
  roleName: string;
  pages: Record<PageKey, { isAllowed: boolean; isOverridden: boolean }>;
}

/** The full role x page matrix for a restaurant - defaults merged with any
 * explicit RolePageAccess overrides. Includes every system/baseline role
 * (isSystemRole: true - shared across all restaurants) EXCEPT 'customer',
 * which never logs into the dashboard and has no nav items of its own, plus
 * any of THIS restaurant's own custom roles (restaurantId match - see
 * server/src/models/Role.ts and services/customRoleService.ts). Deliberately
 * scoped per restaurant so one tenant's custom roles never leak into
 * another's matrix. */
export async function getRoleMatrix(restaurantId: string): Promise<RoleMatrixRow[]> {
  const roles = await Role.findAll({
    where: {
      name: { [Op.ne]: 'customer' },
      [Op.or]: [{ isSystemRole: true }, { restaurantId }],
    },
    order: [['name', 'ASC']],
  });
  const overrides = await RolePageAccess.findAll({ where: { restaurantId } });
  const overrideByRoleAndPage = new Map(overrides.map((o) => [`${o.roleId}:${o.pageKey}`, o.isAllowed]));

  return roles.map((role) => {
    const pages = {} as RoleMatrixRow['pages'];
    for (const pageKey of PAGE_KEYS) {
      const overrideKey = `${role.id}:${pageKey}`;
      if (overrideByRoleAndPage.has(overrideKey)) {
        pages[pageKey] = { isAllowed: overrideByRoleAndPage.get(overrideKey)!, isOverridden: true };
      } else {
        pages[pageKey] = { isAllowed: isPageAllowedByDefault(pageKey, role.name), isOverridden: false };
      }
    }
    return { roleId: role.id, roleName: role.name, pages };
  });
}

/** Sets (creates or updates) an explicit RolePageAccess override for one
 * (restaurant, role, page). Applies to every member of that role, in that
 * restaurant, immediately. */
export async function setRolePageAccess(
  restaurantId: string,
  roleId: string,
  pageKey: PageKey,
  isAllowed: boolean,
): Promise<RolePageAccess> {
  const role = await Role.findByPk(roleId);
  // A role usable in this restaurant is either a system/baseline role
  // (shared across all restaurants) or one of THIS restaurant's own custom
  // roles - never another restaurant's custom role (tenant isolation, same
  // scoping as getRoleMatrix above).
  if (!role || (!role.isSystemRole && role.restaurantId !== restaurantId)) {
    throw ApiError.notFound('Role not found');
  }

  const [row] = await RolePageAccess.findOrCreate({
    where: { restaurantId, roleId, pageKey },
    defaults: { restaurantId, roleId, pageKey, isAllowed },
  });
  if (row.isAllowed !== isAllowed) {
    row.isAllowed = isAllowed;
    await row.save();
  }
  return row;
}

export interface UserPageAccessRow {
  pageKey: PageKey;
  label: string;
  isAllowed: boolean;
  isPersonalOverride: boolean;
}

/** One staff member's full resolved page-access list, plus which pages carry
 * a personal (UserPageAccessOverride) exception vs. inheriting the
 * restaurant's role default. */
export async function getUserPageAccess(restaurantId: string, userId: string): Promise<UserPageAccessRow[]> {
  const membership = await RestaurantUser.findOne({
    where: { restaurantId, userId },
    include: [{ model: Role, as: 'role' }],
  });
  if (!membership) {
    throw ApiError.notFound('Staff member not found');
  }
  const role = membership.get('role') as Role;

  const [userOverrides, roleOverrides] = await Promise.all([
    UserPageAccessOverride.findAll({ where: { restaurantId, userId } }),
    RolePageAccess.findAll({ where: { restaurantId, roleId: membership.roleId } }),
  ]);
  const userOverrideByPage = new Map(userOverrides.map((o) => [o.pageKey, o.isAllowed]));
  const roleOverrideByPage = new Map(roleOverrides.map((o) => [o.pageKey, o.isAllowed]));

  return PAGE_DEFINITIONS.map(({ key: pageKey, label }) => {
    if (userOverrideByPage.has(pageKey)) {
      return { pageKey, label, isAllowed: userOverrideByPage.get(pageKey)!, isPersonalOverride: true };
    }
    const isAllowed = roleOverrideByPage.has(pageKey)
      ? roleOverrideByPage.get(pageKey)!
      : isPageAllowedByDefault(pageKey, role.name);
    return { pageKey, label, isAllowed, isPersonalOverride: false };
  });
}

/** Sets (creates or updates) a personal UserPageAccessOverride for one
 * (restaurant, user, page) - takes priority over the role's default/override
 * for this user only. */
export async function setUserPageAccess(
  restaurantId: string,
  userId: string,
  pageKey: PageKey,
  isAllowed: boolean,
): Promise<UserPageAccessOverride> {
  const membership = await RestaurantUser.findOne({ where: { restaurantId, userId } });
  if (!membership) {
    throw ApiError.notFound('Staff member not found');
  }

  const [row] = await UserPageAccessOverride.findOrCreate({
    where: { restaurantId, userId, pageKey },
    defaults: { restaurantId, userId, pageKey, isAllowed },
  });
  if (row.isAllowed !== isAllowed) {
    row.isAllowed = isAllowed;
    await row.save();
  }
  return row;
}
