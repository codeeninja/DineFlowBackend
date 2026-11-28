import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface PurchaseOrderItemAttributes {
  id: string;
  purchaseOrderId: string;
  ingredientId: string;
  quantity: number;
  costPerUnit: number;
  createdAt?: Date;
  updatedAt?: Date;
}

type PurchaseOrderItemCreationAttributes = Optional<PurchaseOrderItemAttributes, 'id'>;

export class PurchaseOrderItem
  extends Model<PurchaseOrderItemAttributes, PurchaseOrderItemCreationAttributes>
  implements PurchaseOrderItemAttributes
{
  declare id: string;
  declare purchaseOrderId: string;
  declare ingredientId: string;
  declare quantity: number;
  declare costPerUnit: number;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

function decimalGetter(field: string) {
  return function (this: PurchaseOrderItem) {
    const raw = this.getDataValue(field as keyof PurchaseOrderItemAttributes);
    return raw === null || raw === undefined ? raw : Number(raw);
  };
}

export function initPurchaseOrderItemModel(sequelize: Sequelize): typeof PurchaseOrderItem {
  PurchaseOrderItem.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      purchaseOrderId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'purchase_order_id',
      },
      ingredientId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'ingredient_id',
      },
      quantity: {
        type: DataTypes.DECIMAL(12, 3),
        allowNull: false,
        get: decimalGetter('quantity'),
      },
      costPerUnit: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        field: 'cost_per_unit',
        get: decimalGetter('costPerUnit'),
      },
    },
    {
      sequelize,
      tableName: 'purchase_order_items',
      modelName: 'PurchaseOrderItem',
      underscored: true,
      timestamps: true,
    },
  );

  return PurchaseOrderItem;
}
