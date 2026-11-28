import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface CustomerAttributes {
  id: string;
  restaurantId: string | null;
  phone: string;
  name: string;
  email: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type CustomerCreationAttributes = Optional<CustomerAttributes, 'id' | 'restaurantId' | 'email'>;

export class Customer extends Model<CustomerAttributes, CustomerCreationAttributes> implements CustomerAttributes {
  declare id: string;
  declare restaurantId: string | null;
  declare phone: string;
  declare name: string;
  declare email: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initCustomerModel(sequelize: Sequelize): typeof Customer {
  Customer.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      restaurantId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'restaurant_id',
      },
      phone: {
        type: DataTypes.STRING(20),
        allowNull: false,
      },
      name: {
        type: DataTypes.STRING(150),
        allowNull: false,
      },
      email: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
    },
    {
      sequelize,
      tableName: 'customers',
      modelName: 'Customer',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['restaurant_id', 'phone'] }],
    },
  );

  return Customer;
}
