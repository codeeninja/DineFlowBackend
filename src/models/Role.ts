import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface RoleAttributes {
  id: string;
  name: string;
  description: string | null;
  // NULL = system/baseline role shared by every restaurant (owner, manager,
  // cashier, kitchen_staff, waiter, customer - see
  // server/src/seeders/20260101000001-seed-roles-and-permissions.js). A
  // non-null value scopes this row to exactly one restaurant's own
  // custom role - see server/src/services/customRoleService.ts.
  restaurantId: string | null;
  // Redundant-but-convenient mirror of `restaurantId === null`, set once at
  // creation and never flipped afterward. true for the 6 seeded baseline
  // roles, false for every custom role. Prefer this over `restaurantId ===
  // null` in code - it reads as intent ("is this role editable/deletable?")
  // rather than a schema detail.
  isSystemRole: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type RoleCreationAttributes = Optional<
  RoleAttributes,
  'id' | 'description' | 'restaurantId' | 'isSystemRole'
>;

export class Role extends Model<RoleAttributes, RoleCreationAttributes> implements RoleAttributes {
  declare id: string;
  declare name: string;
  declare description: string | null;
  declare restaurantId: string | null;
  declare isSystemRole: boolean;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initRoleModel(sequelize: Sequelize): typeof Role {
  Role.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      name: {
        type: DataTypes.STRING(50),
        allowNull: false,
        // No longer globally unique at the column level - a custom role's
        // name only has to be unique within its own restaurant. See the
        // composite (restaurant_id, name) unique index added by
        // migrations/20261216997001-add-restaurant-scope-to-roles.js, and
        // services/customRoleService.ts for the extra "doesn't collide with a
        // system role name either" application-level check.
      },
      description: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      restaurantId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'restaurant_id',
      },
      isSystemRole: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'is_system_role',
      },
    },
    {
      sequelize,
      tableName: 'roles',
      modelName: 'Role',
      underscored: true,
      timestamps: true,
    },
  );

  return Role;
}
