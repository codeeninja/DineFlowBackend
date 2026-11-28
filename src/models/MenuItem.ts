import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface MenuItemAttributes {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string | null;
  basePrice: number;
  imageUrl: string | null;
  gstRate: number;
  isVegetarian: boolean;
  isVegan: boolean;
  isAvailable: boolean;
  /**
   * A simple list of strings (e.g. ["gluten", "peanuts"]) - not an important
   * relationship to another entity, so storing it as JSON here is consistent
   * with the spec's "no important relationships as JSON" rule.
   */
  allergens: string[];
  prepTimeMinutes: number | null;
  isBestseller: boolean;
  dineInAvailable: boolean;
  takeawayAvailable: boolean;
  deliveryAvailable: boolean;
  displayOrder: number;
  createdAt?: Date;
  updatedAt?: Date;
}

type MenuItemCreationAttributes = Optional<
  MenuItemAttributes,
  | 'id'
  | 'description'
  | 'imageUrl'
  | 'gstRate'
  | 'isVegetarian'
  | 'isVegan'
  | 'isAvailable'
  | 'allergens'
  | 'prepTimeMinutes'
  | 'isBestseller'
  | 'dineInAvailable'
  | 'takeawayAvailable'
  | 'deliveryAvailable'
  | 'displayOrder'
>;

export class MenuItem
  extends Model<MenuItemAttributes, MenuItemCreationAttributes>
  implements MenuItemAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare categoryId: string;
  declare name: string;
  declare description: string | null;
  declare basePrice: number;
  declare imageUrl: string | null;
  declare gstRate: number;
  declare isVegetarian: boolean;
  declare isVegan: boolean;
  declare isAvailable: boolean;
  declare allergens: string[];
  declare prepTimeMinutes: number | null;
  declare isBestseller: boolean;
  declare dineInAvailable: boolean;
  declare takeawayAvailable: boolean;
  declare deliveryAvailable: boolean;
  declare displayOrder: number;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initMenuItemModel(sequelize: Sequelize): typeof MenuItem {
  MenuItem.init(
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
      categoryId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'category_id',
      },
      name: {
        type: DataTypes.STRING(150),
        allowNull: false,
      },
      description: {
        type: DataTypes.STRING(2000),
        allowNull: true,
      },
      basePrice: {
        // Stored as DECIMAL (never FLOAT) for money. Sequelize returns
        // DECIMAL columns as strings by default; this getter/setter pair
        // coerces to/from a JS number at the model boundary for ergonomics
        // while the DB column itself stays an exact-precision DECIMAL(10,2).
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        field: 'base_price',
        get(this: MenuItem) {
          const raw = this.getDataValue('basePrice');
          return raw === null || raw === undefined ? raw : Number(raw);
        },
      },
      imageUrl: {
        type: DataTypes.STRING(2048),
        allowNull: true,
        field: 'image_url',
      },
      gstRate: {
        type: DataTypes.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 0,
        field: 'gst_rate',
        get(this: MenuItem) {
          const raw = this.getDataValue('gstRate');
          return raw === null || raw === undefined ? raw : Number(raw);
        },
      },
      isVegetarian: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'is_vegetarian',
      },
      isVegan: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'is_vegan',
      },
      isAvailable: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_available',
      },
      allergens: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      prepTimeMinutes: {
        type: DataTypes.INTEGER,
        allowNull: true,
        field: 'prep_time_minutes',
      },
      isBestseller: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'is_bestseller',
      },
      dineInAvailable: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'dine_in_available',
      },
      takeawayAvailable: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'takeaway_available',
      },
      deliveryAvailable: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'delivery_available',
      },
      displayOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'display_order',
      },
    },
    {
      sequelize,
      tableName: 'menu_items',
      modelName: 'MenuItem',
      underscored: true,
      timestamps: true,
    },
  );

  return MenuItem;
}
