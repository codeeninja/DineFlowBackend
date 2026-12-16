import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

// Page-level access control: an EXPLICIT override of a page's visibility for
// every member of a given role, within a given restaurant. Only deviations
// from the static default (see server/src/constants/pageAccess.ts's
// `isPageAllowedByDefault`) need a row here - a (restaurant, role, page)
// combination with no row simply falls back to that static default. See
// server/src/services/pageAccessService.ts for the full resolution order
// (per-user override > per-role override > static default).
export interface RolePageAccessAttributes {
  id: string;
  restaurantId: string;
  roleId: string;
  pageKey: string;
  isAllowed: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type RolePageAccessCreationAttributes = Optional<RolePageAccessAttributes, 'id'>;

export class RolePageAccess
  extends Model<RolePageAccessAttributes, RolePageAccessCreationAttributes>
  implements RolePageAccessAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare roleId: string;
  declare pageKey: string;
  declare isAllowed: boolean;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initRolePageAccessModel(sequelize: Sequelize): typeof RolePageAccess {
  RolePageAccess.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      restaurantId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'restaurant_id',
      },
      roleId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'role_id',
      },
      pageKey: {
        type: DataTypes.STRING(50),
        allowNull: false,
        field: 'page_key',
      },
      isAllowed: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        field: 'is_allowed',
      },
    },
    {
      sequelize,
      tableName: 'role_page_access',
      modelName: 'RolePageAccess',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['restaurant_id', 'role_id', 'page_key'] }],
    },
  );

  return RolePageAccess;
}
