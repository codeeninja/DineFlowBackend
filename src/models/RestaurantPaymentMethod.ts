import { DataTypes, Model, Optional, Sequelize } from 'sequelize';
import { PAYMENT_METHODS, PaymentMethod } from './Payment';

export interface RestaurantPaymentMethodAttributes {
  id: string;
  restaurantId: string;
  method: PaymentMethod;
  isEnabled: boolean;
  displayOrder: number;
  createdAt?: Date;
  updatedAt?: Date;
}

type RestaurantPaymentMethodCreationAttributes = Optional<
  RestaurantPaymentMethodAttributes,
  'id' | 'isEnabled' | 'displayOrder'
>;

export class RestaurantPaymentMethod
  extends Model<RestaurantPaymentMethodAttributes, RestaurantPaymentMethodCreationAttributes>
  implements RestaurantPaymentMethodAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare method: PaymentMethod;
  declare isEnabled: boolean;
  declare displayOrder: number;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initRestaurantPaymentMethodModel(sequelize: Sequelize): typeof RestaurantPaymentMethod {
  RestaurantPaymentMethod.init(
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
      method: {
        type: DataTypes.ENUM(...PAYMENT_METHODS),
        allowNull: false,
      },
      isEnabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_enabled',
      },
      displayOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'display_order',
      },
    },
    {
      sequelize,
      tableName: 'restaurant_payment_methods',
      modelName: 'RestaurantPaymentMethod',
      underscored: true,
      timestamps: true,
    },
  );

  return RestaurantPaymentMethod;
}
