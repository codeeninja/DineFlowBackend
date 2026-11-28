import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface RestaurantBranchAttributes {
  id: string;
  restaurantId: string;
  name: string;
  address: string | null;
  isMain: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type RestaurantBranchCreationAttributes = Optional<RestaurantBranchAttributes, 'id' | 'address' | 'isMain'>;

export class RestaurantBranch
  extends Model<RestaurantBranchAttributes, RestaurantBranchCreationAttributes>
  implements RestaurantBranchAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare name: string;
  declare address: string | null;
  declare isMain: boolean;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initRestaurantBranchModel(sequelize: Sequelize): typeof RestaurantBranch {
  RestaurantBranch.init(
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
      name: {
        type: DataTypes.STRING(150),
        allowNull: false,
      },
      address: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      isMain: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_main',
      },
    },
    {
      sequelize,
      tableName: 'restaurant_branches',
      modelName: 'RestaurantBranch',
      underscored: true,
      timestamps: true,
    },
  );

  return RestaurantBranch;
}
