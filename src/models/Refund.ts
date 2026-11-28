import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const REFUND_STATUSES = ['pending', 'completed', 'rejected'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export interface RefundAttributes {
  id: string;
  paymentId: string;
  amount: number;
  reason: string;
  authorizedByUserId: string | null;
  status: RefundStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

type RefundCreationAttributes = Optional<RefundAttributes, 'id' | 'authorizedByUserId' | 'status'>;

export class Refund extends Model<RefundAttributes, RefundCreationAttributes> implements RefundAttributes {
  declare id: string;
  declare paymentId: string;
  declare amount: number;
  declare reason: string;
  declare authorizedByUserId: string | null;
  declare status: RefundStatus;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

function decimalGetter(field: string) {
  return function (this: Refund) {
    const raw = this.getDataValue(field as keyof RefundAttributes);
    return raw === null || raw === undefined ? raw : Number(raw);
  };
}

export function initRefundModel(sequelize: Sequelize): typeof Refund {
  Refund.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      paymentId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'payment_id',
      },
      amount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        get: decimalGetter('amount'),
      },
      reason: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      authorizedByUserId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'authorized_by_user_id',
      },
      status: {
        type: DataTypes.ENUM(...REFUND_STATUSES),
        allowNull: false,
        defaultValue: 'pending',
      },
    },
    {
      sequelize,
      tableName: 'refunds',
      modelName: 'Refund',
      underscored: true,
      timestamps: true,
    },
  );

  return Refund;
}
