import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface OrderItemAddonAttributes {
  id: string;
  orderItemId: string;
  addonId: string | null;
  addonNameSnapshot: string;
  addonPriceSnapshot: number;
  createdAt?: Date;
  updatedAt?: Date;
}

type OrderItemAddonCreationAttributes = Optional<OrderItemAddonAttributes, 'id' | 'addonId'>;

export class OrderItemAddon
  extends Model<OrderItemAddonAttributes, OrderItemAddonCreationAttributes>
  implements OrderItemAddonAttributes
{
  declare id: string;
  declare orderItemId: string;
  declare addonId: string | null;
  declare addonNameSnapshot: string;
  declare addonPriceSnapshot: number;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initOrderItemAddonModel(sequelize: Sequelize): typeof OrderItemAddon {
  OrderItemAddon.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      orderItemId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'order_item_id',
      },
      addonId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'addon_id',
      },
      addonNameSnapshot: {
        type: DataTypes.STRING(100),
        allowNull: false,
        field: 'addon_name_snapshot',
      },
      addonPriceSnapshot: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        field: 'addon_price_snapshot',
        get(this: OrderItemAddon) {
          const raw = this.getDataValue('addonPriceSnapshot');
          return raw === null || raw === undefined ? raw : Number(raw);
        },
      },
    },
    {
      sequelize,
      tableName: 'order_item_addons',
      modelName: 'OrderItemAddon',
      underscored: true,
      timestamps: true,
    },
  );

  return OrderItemAddon;
}
