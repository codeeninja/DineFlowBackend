import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

// Page-level access control: an EXPLICIT per-user exception, layered on top
// of (and taking priority over) RolePageAccess - e.g. "waiters normally can't
// see Reports, but let THIS SPECIFIC waiter see it" without changing the
// Waiter role for everyone else. See
// server/src/services/pageAccessService.ts for the full resolution order
// (per-user override > per-role override > static default in
// server/src/constants/pageAccess.ts).
export interface UserPageAccessOverrideAttributes {
  id: string;
  restaurantId: string;
  userId: string;
  pageKey: string;
  isAllowed: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type UserPageAccessOverrideCreationAttributes = Optional<UserPageAccessOverrideAttributes, 'id'>;

export class UserPageAccessOverride
  extends Model<UserPageAccessOverrideAttributes, UserPageAccessOverrideCreationAttributes>
  implements UserPageAccessOverrideAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare userId: string;
  declare pageKey: string;
  declare isAllowed: boolean;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initUserPageAccessOverrideModel(sequelize: Sequelize): typeof UserPageAccessOverride {
  UserPageAccessOverride.init(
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
      userId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'user_id',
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
      tableName: 'user_page_access_overrides',
      modelName: 'UserPageAccessOverride',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['restaurant_id', 'user_id', 'page_key'] }],
    },
  );

  return UserPageAccessOverride;
}
