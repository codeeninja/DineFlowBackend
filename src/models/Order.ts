import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const ORDER_TYPES = ['dine_in', 'takeaway'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const ORDER_STATUSES = [
  'pending',
  'accepted',
  'preparing',
  'ready',
  'served',
  'completed',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ['unpaid', 'paid', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface OrderAttributes {
  id: string;
  restaurantId: string;
  branchId: string | null;
  orderNumber: string;
  orderType: OrderType;
  tableId: string | null;
  tableSessionId: string | null;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  status: OrderStatus;
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  paymentStatus: PaymentStatus;
  idempotencyKey: string | null;
  createdByUserId: string | null;
  cancelReason: string | null;
  /**
   * Which group-ordering participant placed this order (null for takeaway
   * orders or any order with no group-ordering participant involved) - see
   * TableSessionParticipant.ts / groupOrderService.ts. `participantName` is
   * a snapshot (consistent with this model's other *Snapshot-style fields
   * elsewhere) so the bill still reads correctly even if the participant
   * row is later removed.
   */
  participantId: string | null;
  participantName: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type OrderCreationAttributes = Optional<
  OrderAttributes,
  | 'id'
  | 'branchId'
  | 'tableId'
  | 'tableSessionId'
  | 'customerId'
  | 'customerName'
  | 'customerPhone'
  | 'status'
  | 'subtotal'
  | 'taxAmount'
  | 'discountAmount'
  | 'totalAmount'
  | 'paymentStatus'
  | 'idempotencyKey'
  | 'createdByUserId'
  | 'cancelReason'
  | 'participantId'
  | 'participantName'
>;

export class Order extends Model<OrderAttributes, OrderCreationAttributes> implements OrderAttributes {
  declare id: string;
  declare restaurantId: string;
  declare branchId: string | null;
  declare orderNumber: string;
  declare orderType: OrderType;
  declare tableId: string | null;
  declare tableSessionId: string | null;
  declare customerId: string | null;
  declare customerName: string | null;
  declare customerPhone: string | null;
  declare status: OrderStatus;
  declare subtotal: number;
  declare taxAmount: number;
  declare discountAmount: number;
  declare totalAmount: number;
  declare paymentStatus: PaymentStatus;
  declare idempotencyKey: string | null;
  declare createdByUserId: string | null;
  declare cancelReason: string | null;
  declare participantId: string | null;
  declare participantName: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

function decimalGetter(field: string) {
  return function (this: Order) {
    const raw = this.getDataValue(field as keyof OrderAttributes);
    return raw === null || raw === undefined ? raw : Number(raw);
  };
}

export function initOrderModel(sequelize: Sequelize): typeof Order {
  Order.init(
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
      branchId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'branch_id',
      },
      orderNumber: {
        type: DataTypes.STRING(20),
        allowNull: false,
        field: 'order_number',
      },
      orderType: {
        type: DataTypes.ENUM(...ORDER_TYPES),
        allowNull: false,
        field: 'order_type',
      },
      tableId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'table_id',
      },
      tableSessionId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'table_session_id',
      },
      customerId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'customer_id',
      },
      customerName: {
        type: DataTypes.STRING(150),
        allowNull: true,
        field: 'customer_name',
      },
      customerPhone: {
        type: DataTypes.STRING(20),
        allowNull: true,
        field: 'customer_phone',
      },
      status: {
        type: DataTypes.ENUM(...ORDER_STATUSES),
        allowNull: false,
        defaultValue: 'pending',
      },
      subtotal: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
        get: decimalGetter('subtotal'),
      },
      taxAmount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
        field: 'tax_amount',
        get: decimalGetter('taxAmount'),
      },
      discountAmount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
        field: 'discount_amount',
        get: decimalGetter('discountAmount'),
      },
      totalAmount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
        field: 'total_amount',
        get: decimalGetter('totalAmount'),
      },
      paymentStatus: {
        type: DataTypes.ENUM(...PAYMENT_STATUSES),
        allowNull: false,
        defaultValue: 'unpaid',
        field: 'payment_status',
      },
      idempotencyKey: {
        type: DataTypes.STRING(100),
        allowNull: true,
        field: 'idempotency_key',
      },
      createdByUserId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'created_by_user_id',
      },
      cancelReason: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'cancel_reason',
      },
      participantId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'participant_id',
      },
      participantName: {
        type: DataTypes.STRING(150),
        allowNull: true,
        field: 'participant_name',
      },
    },
    {
      sequelize,
      tableName: 'orders',
      modelName: 'Order',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['restaurant_id', 'order_number'] }],
    },
  );

  return Order;
}
