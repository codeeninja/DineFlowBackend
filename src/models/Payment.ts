import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const PAYMENT_METHODS = ['cash', 'card', 'upi', 'online'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_RECORD_STATUSES = ['pending', 'completed', 'failed', 'refunded'] as const;
export type PaymentRecordStatus = (typeof PAYMENT_RECORD_STATUSES)[number];

export interface PaymentAttributes {
  id: string;
  orderId: string;
  restaurantId: string;
  amount: number;
  method: PaymentMethod;
  status: PaymentRecordStatus;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  razorpaySignature: string | null;
  paidAt: Date | null;
  refundedAmount: number;
  recordedByUserId: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type PaymentCreationAttributes = Optional<
  PaymentAttributes,
  | 'id'
  | 'status'
  | 'razorpayOrderId'
  | 'razorpayPaymentId'
  | 'razorpaySignature'
  | 'paidAt'
  | 'refundedAmount'
  | 'recordedByUserId'
>;

export class Payment extends Model<PaymentAttributes, PaymentCreationAttributes> implements PaymentAttributes {
  declare id: string;
  declare orderId: string;
  declare restaurantId: string;
  declare amount: number;
  declare method: PaymentMethod;
  declare status: PaymentRecordStatus;
  declare razorpayOrderId: string | null;
  declare razorpayPaymentId: string | null;
  declare razorpaySignature: string | null;
  declare paidAt: Date | null;
  declare refundedAmount: number;
  declare recordedByUserId: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

function decimalGetter(field: string) {
  return function (this: Payment) {
    const raw = this.getDataValue(field as keyof PaymentAttributes);
    return raw === null || raw === undefined ? raw : Number(raw);
  };
}

export function initPaymentModel(sequelize: Sequelize): typeof Payment {
  Payment.init(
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
      restaurantId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'restaurant_id',
      },
      amount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        get: decimalGetter('amount'),
      },
      method: {
        type: DataTypes.ENUM(...PAYMENT_METHODS),
        allowNull: false,
      },
      status: {
        type: DataTypes.ENUM(...PAYMENT_RECORD_STATUSES),
        allowNull: false,
        defaultValue: 'pending',
      },
      razorpayOrderId: {
        type: DataTypes.STRING(100),
        allowNull: true,
        field: 'razorpay_order_id',
      },
      razorpayPaymentId: {
        type: DataTypes.STRING(100),
        allowNull: true,
        field: 'razorpay_payment_id',
      },
      razorpaySignature: {
        type: DataTypes.STRING(255),
        allowNull: true,
        field: 'razorpay_signature',
      },
      paidAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'paid_at',
      },
      refundedAmount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
        field: 'refunded_amount',
        get: decimalGetter('refundedAmount'),
      },
      recordedByUserId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'recorded_by_user_id',
      },
    },
    {
      sequelize,
      tableName: 'payments',
      modelName: 'Payment',
      underscored: true,
      timestamps: true,
    },
  );

  return Payment;
}
