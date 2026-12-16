import { DataTypes, Model, Optional, Sequelize } from 'sequelize';
import { MODULE_KEYS, ModuleKey } from '../constants/moduleLicensing';

export interface RestaurantModuleLicenseAttributes {
  id: string;
  restaurantId: string;
  moduleKey: ModuleKey;
  isEnabled: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type RestaurantModuleLicenseCreationAttributes = Optional<RestaurantModuleLicenseAttributes, 'id' | 'isEnabled'>;

/**
 * Per-restaurant module licensing (platform superadmin feature toggles) - see
 * server/src/constants/moduleLicensing.ts for the fixed list of valid
 * `moduleKey` values and server/src/services/moduleLicensingService.ts for
 * the business logic.
 *
 * Convention: **absence of a row means the module is enabled**. This table
 * only ever needs a row for a module that has been explicitly *disabled* for
 * a restaurant - a brand-new restaurant (or any module added to the fixed
 * list in the future) starts with every module enabled with zero rows here,
 * which is both the simplest possible "ship with everything enabled by
 * default" behavior and avoids a backfill migration entirely. See
 * `isModuleEnabled` in moduleLicensingService.ts, which defaults to `true`
 * when no row exists.
 */
export class RestaurantModuleLicense
  extends Model<RestaurantModuleLicenseAttributes, RestaurantModuleLicenseCreationAttributes>
  implements RestaurantModuleLicenseAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare moduleKey: ModuleKey;
  declare isEnabled: boolean;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initRestaurantModuleLicenseModel(sequelize: Sequelize): typeof RestaurantModuleLicense {
  RestaurantModuleLicense.init(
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
      moduleKey: {
        // Plain STRING (validated at the application layer against
        // MODULE_KEYS - see validation/moduleLicensingSchemas.ts) rather than
        // a Postgres ENUM, so the fixed list in moduleLicensing.ts can grow
        // without a migration to alter a DB-level enum type.
        type: DataTypes.STRING(50),
        allowNull: false,
        field: 'module_key',
        validate: {
          isIn: [MODULE_KEYS as unknown as string[]],
        },
      },
      isEnabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_enabled',
      },
    },
    {
      sequelize,
      tableName: 'restaurant_module_licenses',
      modelName: 'RestaurantModuleLicense',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['restaurant_id', 'module_key'] }],
    },
  );

  return RestaurantModuleLicense;
}
