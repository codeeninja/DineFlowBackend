import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface RestaurantAttributes {
  id: string;
  name: string;
  slug: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  // The company/brand this restaurant belongs to - see models/Organization.ts.
  // Nullable so pre-existing/legacy rows can never be left in a broken state,
  // but every restaurant created through authService.createRestaurantAndOwner
  // (both the public self-signup flow and super-admin provisioning) always
  // has one set, auto-creating a single-restaurant Organization when none is
  // explicitly chosen. See
  // server/src/migrations/20261216160001-create-organizations.js for the
  // one-time backfill that covers restaurants that predate this column.
  organizationId: string | null;
  // Settings module fields (restaurant profile) - see
  // server/src/migrations/20261203100001-alter-restaurants-add-settings-fields.js
  // and server/src/services/settingsService.ts. `slug` is deliberately NOT
  // editable through the Settings API - see settingsSchemas.ts.
  address: string | null;
  logoUrl: string | null;
  gstin: string | null;
  defaultGstRate: number | null;
  serviceChargePct: number;
  createdAt?: Date;
  updatedAt?: Date;
}

type RestaurantCreationAttributes = Optional<
  RestaurantAttributes,
  | 'id'
  | 'email'
  | 'phone'
  | 'isActive'
  | 'address'
  | 'logoUrl'
  | 'gstin'
  | 'defaultGstRate'
  | 'serviceChargePct'
  | 'organizationId'
>;

function decimalGetter(field: string) {
  return function (this: Restaurant) {
    const raw = this.getDataValue(field as keyof RestaurantAttributes);
    return raw === null || raw === undefined ? raw : Number(raw);
  };
}

export class Restaurant
  extends Model<RestaurantAttributes, RestaurantCreationAttributes>
  implements RestaurantAttributes
{
  declare id: string;
  declare name: string;
  declare slug: string;
  declare email: string | null;
  declare phone: string | null;
  declare isActive: boolean;
  declare organizationId: string | null;
  declare address: string | null;
  declare logoUrl: string | null;
  declare gstin: string | null;
  declare defaultGstRate: number | null;
  declare serviceChargePct: number;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initRestaurantModel(sequelize: Sequelize): typeof Restaurant {
  Restaurant.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      name: {
        type: DataTypes.STRING(150),
        allowNull: false,
      },
      slug: {
        type: DataTypes.STRING(170),
        allowNull: false,
        unique: true,
      },
      email: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      phone: {
        type: DataTypes.STRING(30),
        allowNull: true,
      },
      isActive: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_active',
      },
      organizationId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'organization_id',
      },
      address: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      logoUrl: {
        type: DataTypes.STRING(500),
        allowNull: true,
        field: 'logo_url',
      },
      gstin: {
        type: DataTypes.STRING(15),
        allowNull: true,
      },
      defaultGstRate: {
        type: DataTypes.DECIMAL(5, 2),
        allowNull: true,
        field: 'default_gst_rate',
        get: decimalGetter('defaultGstRate'),
      },
      serviceChargePct: {
        type: DataTypes.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 0,
        field: 'service_charge_pct',
        get: decimalGetter('serviceChargePct'),
      },
    },
    {
      sequelize,
      tableName: 'restaurants',
      modelName: 'Restaurant',
      underscored: true,
      timestamps: true,
    },
  );

  return Restaurant;
}
