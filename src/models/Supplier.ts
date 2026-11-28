import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface SupplierAttributes {
  id: string;
  restaurantId: string;
  name: string;
  contactName: string | null;
  phone: string;
  email: string | null;
  address: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type SupplierCreationAttributes = Optional<SupplierAttributes, 'id' | 'contactName' | 'email' | 'address'>;

export class Supplier extends Model<SupplierAttributes, SupplierCreationAttributes> implements SupplierAttributes {
  declare id: string;
  declare restaurantId: string;
  declare name: string;
  declare contactName: string | null;
  declare phone: string;
  declare email: string | null;
  declare address: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initSupplierModel(sequelize: Sequelize): typeof Supplier {
  Supplier.init(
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
      contactName: {
        type: DataTypes.STRING(150),
        allowNull: true,
        field: 'contact_name',
      },
      phone: {
        type: DataTypes.STRING(20),
        allowNull: false,
      },
      email: {
        type: DataTypes.STRING(150),
        allowNull: true,
      },
      address: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
    },
    {
      sequelize,
      tableName: 'suppliers',
      modelName: 'Supplier',
      underscored: true,
      timestamps: true,
    },
  );

  return Supplier;
}
