import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface RestaurantAttributes {
  id: string;
  name: string;
  slug: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type RestaurantCreationAttributes = Optional<RestaurantAttributes, 'id' | 'email' | 'phone' | 'isActive'>;

export class Restaurant
  extends Model<RestaurantAttributes, RestaurantCreationAttributes>
  implements RestaurantAttributes
{
  declare id: string;
  declare name: string;
  declare slug: string;
  declare email: string | null;
  declare phone: string | null;
  declare isActive: boolean;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initRestaurantModel(sequelize: Sequelize): typeof Restaurant {
  Restaurant.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      name: {
        type: DataTypes.STRING(150),
        allowNull: false,
      },
      slug: {
        type: DataTypes.STRING(170),
        allowNull: false,
        unique: true,
      },
      email: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      phone: {
        type: DataTypes.STRING(30),
        allowNull: true,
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
      tableName: 'restaurants',
      modelName: 'Restaurant',
      underscored: true,
      timestamps: true,
    },
  );

  return Restaurant;
}
