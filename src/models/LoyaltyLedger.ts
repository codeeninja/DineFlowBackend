import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

/**
 * One row per order that has ever triggered a loyalty-points award - see
 * services/loyaltyService.ts for the accrual rule. The UNIQUE constraint on
 * `order_id` (enforced at the DB level by the migration) is what makes
 * "awarded exactly once per order" a real guarantee rather than an in-memory
 * flag, safe under concurrent/duplicate triggers.
 */
export interface LoyaltyLedgerAttributes {
  id: string;
  restaurantId: string;
  customerId: string;
  orderId: string;
  points: number;
  createdAt?: Date;
  updatedAt?: Date;
}

type LoyaltyLedgerCreationAttributes = Optional<LoyaltyLedgerAttributes, 'id'>;

export class LoyaltyLedger
  extends Model<LoyaltyLedgerAttributes, LoyaltyLedgerCreationAttributes>
  implements LoyaltyLedgerAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare customerId: string;
  declare orderId: string;
  declare points: number;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initLoyaltyLedgerModel(sequelize: Sequelize): typeof LoyaltyLedger {
  LoyaltyLedger.init(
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
      customerId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'customer_id',
      },
      orderId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'order_id',
      },
      points: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
    },
    {
      sequelize,
      tableName: 'loyalty_ledger',
      modelName: 'LoyaltyLedger',
      underscored: true,
      timestamps: true,
      indexes: [
        { unique: true, fields: ['order_id'] },
        { fields: ['restaurant_id'] },
        { fields: ['customer_id'] },
      ],
    },
  );

  return LoyaltyLedger;
}
