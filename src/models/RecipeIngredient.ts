import { DataTypes, Model, Optional, Sequelize } from 'sequelize';
import { INGREDIENT_UNITS, type IngredientUnit } from './Ingredient';

export interface RecipeIngredientAttributes {
  id: string;
  menuItemId: string;
  ingredientId: string;
  quantityRequired: number;
  unit: IngredientUnit;
  createdAt?: Date;
  updatedAt?: Date;
}

type RecipeIngredientCreationAttributes = Optional<RecipeIngredientAttributes, 'id'>;

export class RecipeIngredient
  extends Model<RecipeIngredientAttributes, RecipeIngredientCreationAttributes>
  implements RecipeIngredientAttributes
{
  declare id: string;
  declare menuItemId: string;
  declare ingredientId: string;
  declare quantityRequired: number;
  declare unit: IngredientUnit;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initRecipeIngredientModel(sequelize: Sequelize): typeof RecipeIngredient {
  RecipeIngredient.init(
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
      ingredientId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'ingredient_id',
      },
      quantityRequired: {
        type: DataTypes.DECIMAL(12, 3),
        allowNull: false,
        field: 'quantity_required',
        get(this: RecipeIngredient) {
          const raw = this.getDataValue('quantityRequired');
          return raw === null || raw === undefined ? raw : Number(raw);
        },
      },
      unit: {
        type: DataTypes.ENUM(...INGREDIENT_UNITS),
        allowNull: false,
      },
    },
    {
      sequelize,
      tableName: 'recipe_ingredients',
      modelName: 'RecipeIngredient',
      underscored: true,
      timestamps: true,
    },
  );

  return RecipeIngredient;
}
