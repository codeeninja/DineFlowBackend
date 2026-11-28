import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const ITEM_KITCHEN_STATUSES = ['new', 'accepted', 'preparing', 'ready', 'served'] as const;
export type ItemKitchenStatus = (typeof ITEM_KITCHEN_STATUSES)[number];

export interface OrderItemAttributes {
  id: string;
  orderId: string;
  menuItemId: string;
  itemNameSnapshot: string;
  unitPriceSnapshot: number;
  gstRateSnapshot: number;
  quantity: number;
  variantId: string | null;
  variantNameSnapshot: string | null;
  variantPriceDeltaSnapshot: number | null;
  specialInstructions: string | null;
  lineTotal: number;
  kitchenStatus: ItemKitchenStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

type OrderItemCreationAttributes = Optional<
  OrderItemAttributes,
  | 'id'
  | 'variantId'
  | 'variantNameSnapshot'
  | 'variantPriceDeltaSnapshot'
  | 'specialInstructions'
  | 'kitchenStatus'
  | 'gstRateSnapshot'
>;

export class OrderItem
  extends Model<OrderItemAttributes, OrderItemCreationAttributes>
  implements OrderItemAttributes
{
  declare id: string;
  declare orderId: string;
  declare menuItemId: string;
  declare itemNameSnapshot: string;
  declare unitPriceSnapshot: number;
  declare gstRateSnapshot: number;
  declare quantity: number;
  declare variantId: string | null;
  declare variantNameSnapshot: string | null;
  declare variantPriceDeltaSnapshot: number | null;
  declare specialInstructions: string | null;
  declare lineTotal: number;
  declare kitchenStatus: ItemKitchenStatus;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

function decimalGetter(field: string) {
  return function (this: OrderItem) {
    const raw = this.getDataValue(field as keyof OrderItemAttributes);
    return raw === null || raw === undefined ? raw : Number(raw);
  };
}

export function initOrderItemModel(sequelize: Sequelize): typeof OrderItem {
  OrderItem.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      orderId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'order_id',
      },
      menuItemId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'menu_item_id',
      },
      itemNameSnapshot: {
        type: DataTypes.STRING(150),
        allowNull: false,
        field: 'item_name_snapshot',
      },
      unitPriceSnapshot: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        field: 'unit_price_snapshot',
        get: decimalGetter('unitPriceSnapshot'),
      },
      gstRateSnapshot: {
        type: DataTypes.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 0,
        field: 'gst_rate_snapshot',
        get: decimalGetter('gstRateSnapshot'),
      },
      quantity: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      variantId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'variant_id',
      },
      variantNameSnapshot: {
        type: DataTypes.STRING(100),
        allowNull: true,
        field: 'variant_name_snapshot',
      },
      variantPriceDeltaSnapshot: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: true,
        field: 'variant_price_delta_snapshot',
        get: decimalGetter('variantPriceDeltaSnapshot'),
      },
      specialInstructions: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'special_instructions',
      },
      lineTotal: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        field: 'line_total',
        get: decimalGetter('lineTotal'),
      },
      kitchenStatus: {
        type: DataTypes.ENUM(...ITEM_KITCHEN_STATUSES),
        allowNull: false,
        defaultValue: 'new',
        field: 'kitchen_status',
      },
    },
    {
      sequelize,
      tableName: 'order_items',
      modelName: 'OrderItem',
      underscored: true,
      timestamps: true,
    },
  );

  return OrderItem;
}
