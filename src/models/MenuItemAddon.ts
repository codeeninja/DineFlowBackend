import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface MenuItemAddonAttributes {
  id: string;
  menuItemId: string;
  name: string;
  price: number;
  isAvailable: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type MenuItemAddonCreationAttributes = Optional<MenuItemAddonAttributes, 'id' | 'price' | 'isAvailable'>;

export class MenuItemAddon
  extends Model<MenuItemAddonAttributes, MenuItemAddonCreationAttributes>
  implements MenuItemAddonAttributes
{
  declare id: string;
  declare menuItemId: string;
  declare name: string;
  declare price: number;
  declare isAvailable: boolean;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initMenuItemAddonModel(sequelize: Sequelize): typeof MenuItemAddon {
  MenuItemAddon.init(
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
      price: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
        get(this: MenuItemAddon) {
          const raw = this.getDataValue('price');
          return raw === null || raw === undefined ? raw : Number(raw);
        },
      },
      isAvailable: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_available',
      },
    },
    {
      sequelize,
      tableName: 'menu_item_addons',
      modelName: 'MenuItemAddon',
      underscored: true,
      timestamps: true,
    },
  );

  return MenuItemAddon;
}
