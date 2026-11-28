import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const INGREDIENT_UNITS = ['g', 'kg', 'ml', 'l', 'pcs', 'other'] as const;
export type IngredientUnit = (typeof INGREDIENT_UNITS)[number];

export interface IngredientAttributes {
  id: string;
  restaurantId: string;
  name: string;
  unit: IngredientUnit;
  currentStock: number;
  minStockLevel: number;
  costPerUnit: number | null;
  supplierId: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type IngredientCreationAttributes = Optional<
  IngredientAttributes,
  'id' | 'currentStock' | 'minStockLevel' | 'costPerUnit' | 'supplierId'
>;

export class Ingredient
  extends Model<IngredientAttributes, IngredientCreationAttributes>
  implements IngredientAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare name: string;
  declare unit: IngredientUnit;
  declare currentStock: number;
  declare minStockLevel: number;
  declare costPerUnit: number | null;
  declare supplierId: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

function decimalGetter(field: string) {
  return function (this: Ingredient) {
    const raw = this.getDataValue(field as keyof IngredientAttributes);
    return raw === null || raw === undefined ? raw : Number(raw);
  };
}

export function initIngredientModel(sequelize: Sequelize): typeof Ingredient {
  Ingredient.init(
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
      name: {
        type: DataTypes.STRING(150),
        allowNull: false,
      },
      unit: {
        type: DataTypes.ENUM(...INGREDIENT_UNITS),
        allowNull: false,
      },
      // DECIMAL columns come back from pg as strings by default - the
      // getter coerces to a JS number at the model boundary (same pattern as
      // MenuItem.basePrice/Order.subtotal etc.), while the column itself
      // stays an exact-precision DECIMAL(12,3) so fractional units (0.5 kg)
      // are never lossy.
      currentStock: {
        type: DataTypes.DECIMAL(12, 3),
        allowNull: false,
        defaultValue: 0,
        field: 'current_stock',
        get: decimalGetter('currentStock'),
      },
      minStockLevel: {
        type: DataTypes.DECIMAL(12, 3),
        allowNull: false,
        defaultValue: 0,
        field: 'min_stock_level',
        get: decimalGetter('minStockLevel'),
      },
      costPerUnit: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: true,
        field: 'cost_per_unit',
        get: decimalGetter('costPerUnit'),
      },
      supplierId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'supplier_id',
      },
    },
    {
      sequelize,
      tableName: 'ingredients',
      modelName: 'Ingredient',
      underscored: true,
      timestamps: true,
    },
  );

  return Ingredient;
}
