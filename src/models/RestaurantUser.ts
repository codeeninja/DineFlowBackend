import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface RestaurantUserAttributes {
  id: string;
  restaurantId: string;
  userId: string;
  roleId: string;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type RestaurantUserCreationAttributes = Optional<RestaurantUserAttributes, 'id' | 'isActive'>;

export class RestaurantUser
  extends Model<RestaurantUserAttributes, RestaurantUserCreationAttributes>
  implements RestaurantUserAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare userId: string;
  declare roleId: string;
  declare isActive: boolean;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initRestaurantUserModel(sequelize: Sequelize): typeof RestaurantUser {
  RestaurantUser.init(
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
      roleId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'role_id',
      },
      isActive: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_active',
      },
    },
    {
      sequelize,
      tableName: 'restaurant_users',
      modelName: 'RestaurantUser',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['restaurant_id', 'user_id'] }],
    },
  );

  return RestaurantUser;
}
