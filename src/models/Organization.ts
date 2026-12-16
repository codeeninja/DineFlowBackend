import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

// The company/brand that can own one or more Restaurant tenants (see
// Restaurant.ts's `organizationId`). Today's flat "one SuperAdmin oversees
// many independent Restaurant rows" model stays the default: every Restaurant
// still gets its own single-restaurant Organization automatically unless an
// existing one is explicitly chosen at provisioning time - see
// server/src/services/{authService,organizationService}.ts.
export interface OrganizationAttributes {
  id: string;
  name: string;
  code: string;
  contactEmail: string | null;
  contactPhone: string | null;
  country: string | null;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type OrganizationCreationAttributes = Optional<
  OrganizationAttributes,
  'id' | 'contactEmail' | 'contactPhone' | 'country' | 'isActive'
>;

export class Organization
  extends Model<OrganizationAttributes, OrganizationCreationAttributes>
  implements OrganizationAttributes
{
  declare id: string;
  declare name: string;
  declare code: string;
  declare contactEmail: string | null;
  declare contactPhone: string | null;
  declare country: string | null;
  declare isActive: boolean;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initOrganizationModel(sequelize: Sequelize): typeof Organization {
  Organization.init(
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
      // Short human-readable identifier (e.g. "PFH001") - unique platform-wide.
      // Immutable once set (same discipline as Restaurant.slug) - see
      // validation/platformSchemas.ts, which never accepts `code` on update.
      code: {
        type: DataTypes.STRING(20),
        allowNull: false,
        unique: true,
      },
      contactEmail: {
        type: DataTypes.STRING(255),
        allowNull: true,
        field: 'contact_email',
      },
      contactPhone: {
        type: DataTypes.STRING(30),
        allowNull: true,
        field: 'contact_phone',
      },
      // Nullable, defaults to 'India' given this codebase's GST/Rupee context
      // (see Restaurant.gstin/defaultGstRate) - not enforced, since a future
      // organization could legitimately be based elsewhere.
      country: {
        type: DataTypes.STRING(100),
        allowNull: true,
        defaultValue: 'India',
      },
      isActive: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_active',
      },
    },
    {
      sequelize,
      tableName: 'organizations',
      modelName: 'Organization',
      underscored: true,
      timestamps: true,
    },
  );

  return Organization;
}
