import { Op } from 'sequelize';
import { sequelize, Role, Permission, RolePermission, RestaurantUser } from '../models';
import { ApiError } from '../utils/ApiError';
import { MANAGEABLE_ROLE_NAMES } from '../validation/staffSchemas';
import type { CreateCustomRoleInput, UpdateCustomRoleInput } from '../validation/customRoleSchemas';

/** Permissions have no `category`/`module` column (see models/Permission.ts) -
 * every key in this codebase is namespaced `<category>.<action>` (e.g.
 * `menu.manage`, `orders.create`), so the category is inferred from the
 * prefix before the first dot. Falls back to the full key for the unlikely
 * case of a key with no dot. */
export function categoryForPermissionKey(key: string): string {
  const dotIndex = key.indexOf('.');
  return dotIndex === -1 ? key : key.slice(0, dotIndex);
}

function toPermissionShape(permission: Permission) {
  return {
    id: permission.id,
    key: permission.key,
    description: permission.description,
    category: categoryForPermissionKey(permission.key),
  };
}

function toCustomRoleShape(role: Role, permissions: Permission[], staffCount: number) {
  return {
    id: role.id,
    name: role.name,
    description: role.description,
    isSystemRole: role.isSystemRole,
    permissionCount: permissions.length,
    staffCount,
    permissions: permissions.map(toPermissionShape),
    createdAt: role.createdAt,
    updatedAt: role.updatedAt,
  };
}

async function loadCustomRoleWithPermissions(restaurantId: string, roleId: string): Promise<Role> {
  const role = await Role.findOne({
    where: { id: roleId, restaurantId },
    include: [{ model: Permission, as: 'permissions' }],
  });
  if (!role) {
    throw ApiError.notFound('Custom role not found');
  }
  return role;
}

async function staffCountForRole(roleId: string): Promise<number> {
  return RestaurantUser.count({ where: { roleId } });
}

/** Rejects if `name` collides (case-insensitively) with any role name already
 * visible to this restaurant - a system/baseline role (shared by every
 * restaurant) OR one of this restaurant's own other custom roles. `excludeRoleId`
 * lets an update pass its own current name through unchanged. */
async function assertNameAvailable(restaurantId: string, name: string, excludeRoleId?: string): Promise<void> {
  const where: Record<string, unknown> = {
    [Op.and]: [
      sequelize.where(sequelize.fn('lower', sequelize.col('name')), name.toLowerCase()),
      { [Op.or]: [{ restaurantId: null }, { restaurantId }] },
    ],
  };
  if (excludeRoleId) {
    where.id = { [Op.ne]: excludeRoleId };
  }

  const existing = await Role.findOne({ where });
  if (existing) {
    throw ApiError.conflict(`A role named "${name}" already exists for this restaurant`);
  }
}

async function loadPermissionsOrThrow(permissionIds: string[]): Promise<Permission[]> {
  const permissions = await Permission.findAll({ where: { id: permissionIds } });
  if (permissions.length !== permissionIds.length) {
    const foundIds = new Set(permissions.map((p) => p.id));
    const missing = permissionIds.filter((id) => !foundIds.has(id));
    throw ApiError.badRequest(`Unknown permission id(s): ${missing.join(', ')}`);
  }
  return permissions;
}

export async function getPermissionsCatalog() {
  const permissions = await Permission.findAll({ order: [['key', 'ASC']] });
  return permissions.map(toPermissionShape);
}

export async function listCustomRoles(restaurantId: string) {
  const roles = await Role.findAll({
    where: { restaurantId },
    include: [{ model: Permission, as: 'permissions' }],
    order: [['createdAt', 'ASC']],
  });

  return Promise.all(
    roles.map(async (role) => {
      const permissions = (role.get('permissions') as Permission[]) ?? [];
      const staffCount = await staffCountForRole(role.id);
      return toCustomRoleShape(role, permissions, staffCount);
    }),
  );
}

export async function createCustomRole(restaurantId: string, input: CreateCustomRoleInput) {
  const name = input.name.trim();
  await assertNameAvailable(restaurantId, name);
  const permissions = await loadPermissionsOrThrow(input.permissionIds);

  const role = await sequelize.transaction(async (transaction) => {
    const role = await Role.create(
      {
        name,
        description: input.description?.trim() || null,
        restaurantId,
        isSystemRole: false,
      },
      { transaction },
    );

    await RolePermission.bulkCreate(
      permissions.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
      { transaction },
    );

    return role;
  });

  return toCustomRoleShape(role, permissions, 0);
}

export async function updateCustomRole(restaurantId: string, roleId: string, input: UpdateCustomRoleInput) {
  const role = await loadCustomRoleWithPermissions(restaurantId, roleId);
  if (role.isSystemRole) {
    throw ApiError.forbidden('System roles are immutable and cannot be edited');
  }

  if (input.name !== undefined) {
    const name = input.name.trim();
    await assertNameAvailable(restaurantId, name, role.id);
    role.name = name;
  }
  if (input.description !== undefined) {
    role.description = input.description?.trim() || null;
  }

  let permissions = (role.get('permissions') as Permission[]) ?? [];
  if (input.permissionIds !== undefined) {
    if (input.permissionIds.length === 0) {
      throw ApiError.badRequest('A role must have at least one permission');
    }
    permissions = await loadPermissionsOrThrow(input.permissionIds);
  }

  await sequelize.transaction(async (transaction) => {
    await role.save({ transaction });

    if (input.permissionIds !== undefined) {
      await RolePermission.destroy({ where: { roleId: role.id }, transaction });
      await RolePermission.bulkCreate(
        permissions.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
        { transaction },
      );
    }
  });

  const staffCount = await staffCountForRole(role.id);
  return toCustomRoleShape(role, permissions, staffCount);
}

export async function deleteCustomRole(restaurantId: string, roleId: string): Promise<void> {
  const role = await loadCustomRoleWithPermissions(restaurantId, roleId);
  if (role.isSystemRole) {
    throw ApiError.forbidden('System roles cannot be deleted');
  }

  // Counts every membership holding this role, active or not - a
  // deactivated staff member still "holds" the role record and would be
  // left pointing at a deleted roleId.
  const staffCount = await staffCountForRole(role.id);
  if (staffCount > 0) {
    throw ApiError.conflict(
      `${staffCount} staff member(s) currently hold this role. Reassign them to a different role before deleting it.`,
    );
  }

  await sequelize.transaction(async (transaction) => {
    await RolePermission.destroy({ where: { roleId: role.id }, transaction });
    await role.destroy({ transaction });
  });
}

/** The roles a restaurant can assign to a staff member: the platform's
 * manageable system roles (never owner/customer - see
 * validation/staffSchemas.ts's MANAGEABLE_ROLE_NAMES) plus this restaurant's
 * own custom roles. Used to populate the staff add/edit role dropdown - see
 * server/src/routes/restaurantRoutes.ts. */
export async function listAssignableRoles(restaurantId: string) {
  const roles = await Role.findAll({
    where: {
      [Op.or]: [{ restaurantId: null, name: { [Op.in]: [...MANAGEABLE_ROLE_NAMES] } }, { restaurantId }],
    },
    order: [
      ['isSystemRole', 'DESC'],
      ['name', 'ASC'],
    ],
  });

  return roles.map((role) => ({
    id: role.id,
    name: role.name,
    description: role.description,
    isSystemRole: role.isSystemRole,
  }));
}
