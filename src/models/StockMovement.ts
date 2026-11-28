import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const STOCK_MOVEMENT_TYPES = ['purchase', 'sale_deduction', 'adjustment', 'wastage'] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

/**
 * Sign convention (also documented in the migration): `quantity` is POSITIVE
 * for additions (purchase, a positive manual adjustment) and NEGATIVE for
 * reductions (sale_deduction, wastage, a negative manual adjustment).
 * `stockAfter` snapshots the resulting `ingredient.currentStock` right after
 * this movement was applied.
 */
export interface StockMovementAttributes {
  id: string;
  restaurantId: string;
  ingredientId: string;
  type: StockMovementType;
  quantity: number;
  stockAfter: number;
  relatedOrderId: string | null;
  relatedOrderItemId: string | null;
  relatedPurchaseOrderId: string | null;
  performedByUserId: string | null;
  notes: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type StockMovementCreationAttributes = Optional<
  StockMovementAttributes,
  'id' | 'relatedOrderId' | 'relatedOrderItemId' | 'relatedPurchaseOrderId' | 'performedByUserId' | 'notes'
>;

export class StockMovement
  extends Model<StockMovementAttributes, StockMovementCreationAttributes>
  implements StockMovementAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare ingredientId: string;
  declare type: StockMovementType;
  declare quantity: number;
  declare stockAfter: number;
  declare relatedOrderId: string | null;
  declare relatedOrderItemId: string | null;
  declare relatedPurchaseOrderId: string | null;
  declare performedByUserId: string | null;
  declare notes: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

function decimalGetter(field: string) {
  return function (this: StockMovement) {
    const raw = this.getDataValue(field as keyof StockMovementAttributes);
    return raw === null || raw === undefined ? raw : Number(raw);
  };
}

export function initStockMovementModel(sequelize: Sequelize): typeof StockMovement {
  StockMovement.init(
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
      ingredientId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'ingredient_id',
      },
      type: {
        type: DataTypes.ENUM(...STOCK_MOVEMENT_TYPES),
        allowNull: false,
      },
      quantity: {
        type: DataTypes.DECIMAL(12, 3),
        allowNull: false,
        get: decimalGetter('quantity'),
      },
      stockAfter: {
        type: DataTypes.DECIMAL(12, 3),
        allowNull: false,
        field: 'stock_after',
        get: decimalGetter('stockAfter'),
      },
      relatedOrderId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'related_order_id',
      },
      relatedOrderItemId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'related_order_item_id',
      },
      relatedPurchaseOrderId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'related_purchase_order_id',
      },
      performedByUserId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'performed_by_user_id',
      },
      notes: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
    },
    {
      sequelize,
      tableName: 'stock_movements',
      modelName: 'StockMovement',
      underscored: true,
      timestamps: true,
    },
  );

  return StockMovement;
}
