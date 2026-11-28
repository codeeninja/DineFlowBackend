import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface MenuItemVariantAttributes {
  id: string;
  menuItemId: string;
  name: string;
  priceDelta: number;
  isDefault: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type MenuItemVariantCreationAttributes = Optional<MenuItemVariantAttributes, 'id' | 'priceDelta' | 'isDefault'>;

export class MenuItemVariant
  extends Model<MenuItemVariantAttributes, MenuItemVariantCreationAttributes>
  implements MenuItemVariantAttributes
{
  declare id: string;
  declare menuItemId: string;
  declare name: string;
  declare priceDelta: number;
  declare isDefault: boolean;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initMenuItemVariantModel(sequelize: Sequelize): typeof MenuItemVariant {
  MenuItemVariant.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      menuItemId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'menu_item_id',
      },
      name: {
        type: DataTypes.STRING(100),
        allowNull: false,
      },
      priceDelta: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
        field: 'price_delta',
        get(this: MenuItemVariant) {
          const raw = this.getDataValue('priceDelta');
          return raw === null || raw === undefined ? raw : Number(raw);
        },
      },
      isDefault: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'is_default',
      },
    },
    {
      sequelize,
      tableName: 'menu_item_variants',
      modelName: 'MenuItemVariant',
      underscored: true,
      timestamps: true,
    },
  );

  return MenuItemVariant;
}
