import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const PURCHASE_ORDER_STATUSES = ['draft', 'ordered', 'received', 'cancelled'] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

export interface PurchaseOrderAttributes {
  id: string;
  restaurantId: string;
  supplierId: string;
  poNumber: string;
  status: PurchaseOrderStatus;
  expectedDate: string | null;
  receivedDate: string | null;
  totalCost: number | null;
  createdByUserId: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type PurchaseOrderCreationAttributes = Optional<
  PurchaseOrderAttributes,
  'id' | 'status' | 'expectedDate' | 'receivedDate' | 'totalCost' | 'createdByUserId'
>;

export class PurchaseOrder
  extends Model<PurchaseOrderAttributes, PurchaseOrderCreationAttributes>
  implements PurchaseOrderAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare supplierId: string;
  declare poNumber: string;
  declare status: PurchaseOrderStatus;
  declare expectedDate: string | null;
  declare receivedDate: string | null;
  declare totalCost: number | null;
  declare createdByUserId: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initPurchaseOrderModel(sequelize: Sequelize): typeof PurchaseOrder {
  PurchaseOrder.init(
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
      supplierId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'supplier_id',
      },
      poNumber: {
        type: DataTypes.STRING(20),
        allowNull: false,
        field: 'po_number',
      },
      status: {
        type: DataTypes.ENUM(...PURCHASE_ORDER_STATUSES),
        allowNull: false,
        defaultValue: 'draft',
      },
      expectedDate: {
        type: DataTypes.DATEONLY,
        allowNull: true,
        field: 'expected_date',
      },
      receivedDate: {
        type: DataTypes.DATEONLY,
        allowNull: true,
        field: 'received_date',
      },
      totalCost: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: true,
        field: 'total_cost',
        get(this: PurchaseOrder) {
          const raw = this.getDataValue('totalCost');
          return raw === null || raw === undefined ? raw : Number(raw);
        },
      },
      createdByUserId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'created_by_user_id',
      },
    },
    {
      sequelize,
      tableName: 'purchase_orders',
      modelName: 'PurchaseOrder',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['restaurant_id', 'po_number'] }],
    },
  );

  return PurchaseOrder;
}
