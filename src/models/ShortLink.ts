import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const SHORT_LINK_TYPES = ['menu', 'payment', 'portal', 'custom'] as const;
export type ShortLinkType = (typeof SHORT_LINK_TYPES)[number];

export interface ShortLinkAttributes {
  id: string;
  restaurantId: string;
  slug: string;
  type: ShortLinkType;
  destinationUrl: string;
  label: string;
  isActive: boolean;
  clickCount: number;
  createdByUserId: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type ShortLinkCreationAttributes = Optional<
  ShortLinkAttributes,
  'id' | 'isActive' | 'clickCount' | 'createdByUserId'
>;

/**
 * A branded short link (`/l/:slug`) for a restaurant's marketing use - a
 * memorable, trackable URL for a menu, a payment page, a bio-link "portal",
 * or any custom destination. `slug` is globally unique (see the migration)
 * so the public redirect at `/l/:slug` (server/src/routes/publicShortLinkRoutes.ts,
 * mounted directly on the app outside `/api` - a real short URL shouldn't
 * carry an API prefix) can resolve it without knowing which restaurant it
 * belongs to. See server/src/services/shortLinkService.ts for the business
 * logic.
 */
export class ShortLink extends Model<ShortLinkAttributes, ShortLinkCreationAttributes> implements ShortLinkAttributes {
  declare id: string;
  declare restaurantId: string;
  declare slug: string;
  declare type: ShortLinkType;
  declare destinationUrl: string;
  declare label: string;
  declare isActive: boolean;
  declare clickCount: number;
  declare createdByUserId: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initShortLinkModel(sequelize: Sequelize): typeof ShortLink {
  ShortLink.init(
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
      slug: {
        type: DataTypes.STRING(50),
        allowNull: false,
      },
      type: {
        type: DataTypes.ENUM(...SHORT_LINK_TYPES),
        allowNull: false,
      },
      destinationUrl: {
        type: DataTypes.TEXT,
        allowNull: false,
        field: 'destination_url',
      },
      label: {
        type: DataTypes.STRING(150),
        allowNull: false,
      },
      isActive: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_active',
      },
      clickCount: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'click_count',
      },
      createdByUserId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'created_by_user_id',
      },
    },
    {
      sequelize,
      tableName: 'short_links',
      modelName: 'ShortLink',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['slug'] }],
    },
  );

  return ShortLink;
}
