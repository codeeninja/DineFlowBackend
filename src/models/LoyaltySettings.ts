import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

/**
 * Restaurant-scoped configuration for the loyalty program's accrual and
 * redemption rules (Settings module - "Loyalty" tab). One row per
 * restaurant, created lazily (`findOrCreate`) the first time the settings
 * page or the accrual logic needs it - see
 * server/src/services/settingsService.ts's `findOrCreateLoyaltySettings`
 * and server/src/services/loyaltyService.ts, which reads
 * `pointsEarningEnabled`/`pointsPerRupee`/`minOrderAmountToEarn` off this
 * row instead of a hardcoded ratio.
 *
 * `pointsRedemptionEnabled`/`pointValueInRupees`/`minPointsToRedeem`/
 * `maxRedemptionPercentOfBill` are stored here for the settings UI, but
 * DineFlow has no redemption code path yet (no "pay with points" flow on an
 * order/bill) - nothing currently reads them. They're ready for whichever
 * module eventually builds redemption.
 */
export interface LoyaltySettingsAttributes {
  id: string;
  restaurantId: string;
  pointsEarningEnabled: boolean;
  pointsPerRupee: number;
  minOrderAmountToEarn: number;
  pointsRedemptionEnabled: boolean;
  pointValueInRupees: number;
  minPointsToRedeem: number;
  maxRedemptionPercentOfBill: number;
  pointsExpiryEnabled: boolean;
  pointsExpiryDays: number;
  createdAt?: Date;
  updatedAt?: Date;
}

type LoyaltySettingsCreationAttributes = Optional<
  LoyaltySettingsAttributes,
  | 'id'
  | 'pointsEarningEnabled'
  | 'pointsPerRupee'
  | 'minOrderAmountToEarn'
  | 'pointsRedemptionEnabled'
  | 'pointValueInRupees'
  | 'minPointsToRedeem'
  | 'maxRedemptionPercentOfBill'
  | 'pointsExpiryEnabled'
  | 'pointsExpiryDays'
>;

function decimalGetter(field: string) {
  return function (this: LoyaltySettings) {
    const raw = this.getDataValue(field as keyof LoyaltySettingsAttributes);
    return raw === null || raw === undefined ? raw : Number(raw);
  };
}

export class LoyaltySettings
  extends Model<LoyaltySettingsAttributes, LoyaltySettingsCreationAttributes>
  implements LoyaltySettingsAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare pointsEarningEnabled: boolean;
  declare pointsPerRupee: number;
  declare minOrderAmountToEarn: number;
  declare pointsRedemptionEnabled: boolean;
  declare pointValueInRupees: number;
  declare minPointsToRedeem: number;
  declare maxRedemptionPercentOfBill: number;
  declare pointsExpiryEnabled: boolean;
  declare pointsExpiryDays: number;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initLoyaltySettingsModel(sequelize: Sequelize): typeof LoyaltySettings {
  LoyaltySettings.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      restaurantId: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        field: 'restaurant_id',
      },
      pointsEarningEnabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'points_earning_enabled',
      },
      pointsPerRupee: {
        type: DataTypes.DECIMAL(10, 4),
        allowNull: false,
        defaultValue: 1,
        field: 'points_per_rupee',
        get: decimalGetter('pointsPerRupee'),
      },
      minOrderAmountToEarn: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
        field: 'min_order_amount_to_earn',
        get: decimalGetter('minOrderAmountToEarn'),
      },
      pointsRedemptionEnabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'points_redemption_enabled',
      },
      pointValueInRupees: {
        type: DataTypes.DECIMAL(10, 4),
        allowNull: false,
        defaultValue: 0.1,
        field: 'point_value_in_rupees',
        get: decimalGetter('pointValueInRupees'),
      },
      minPointsToRedeem: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 100,
        field: 'min_points_to_redeem',
      },
      maxRedemptionPercentOfBill: {
        type: DataTypes.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 20,
        field: 'max_redemption_percent_of_bill',
        get: decimalGetter('maxRedemptionPercentOfBill'),
      },
      pointsExpiryEnabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'points_expiry_enabled',
      },
      pointsExpiryDays: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 365,
        field: 'points_expiry_days',
      },
    },
    {
      sequelize,
      tableName: 'loyalty_settings',
      modelName: 'LoyaltySettings',
      underscored: true,
      timestamps: true,
    },
  );

  return LoyaltySettings;
}
