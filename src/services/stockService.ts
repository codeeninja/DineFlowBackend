import { Transaction } from 'sequelize';
import { sequelize, Ingredient, StockMovement, RecipeIngredient, OrderItem } from '../models';
import type { StockMovementType } from '../models/StockMovement';
import { ApiError } from '../utils/ApiError';

function round3(n: number): number {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

export interface ApplyMovementParams {
  restaurantId: string;
  ingredientId: string;
  /** Signed quantity - positive adds to stock, negative subtracts. */
  quantitySigned: number;
  type: StockMovementType;
  relatedOrderId?: string | null;
  relatedOrderItemId?: string | null;
  relatedPurchaseOrderId?: string | null;
  performedByUserId?: string | null;
  notes?: string | null;
}

/**
 * The single low-level primitive every stock-changing flow (purchase
 * receiving, sale deduction, manual adjustment/wastage) goes through. Locks
 * the ingredient row `FOR UPDATE` for the lifetime of the caller's
 * transaction - two concurrent callers touching the SAME ingredient
 * serialize on this lock, which is exactly what makes "two simultaneous
 * sales of the last unit" safe: the second caller only reads
 * `currentStock` after the first has committed its decrement.
 *
 * Deliberate product decision (documented here once, applies everywhere):
 * stock is allowed to go negative. Blocking food service entirely because an
 * inventory tracking gap under/over-counted stock is usually the wrong call
 * for a real restaurant - the kitchen must be able to keep cooking. Instead
 * we log a warning and rely on the low-stock query (`currentStock <=
 * minStockLevel`, which negative stock always satisfies) to surface it to
 * staff.
 */
export async function applyStockMovement(
  transaction: Transaction,
  params: ApplyMovementParams,
): Promise<{ ingredient: Ingredient; movement: StockMovement }> {
  const ingredient = await Ingredient.findOne({
    where: { id: params.ingredientId, restaurantId: params.restaurantId },
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (!ingredient) {
    throw ApiError.badRequest(`Ingredient ${params.ingredientId} does not belong to this restaurant`);
  }

  const stockAfter = round3(ingredient.currentStock + params.quantitySigned);
  ingredient.currentStock = stockAfter;
  await ingredient.save({ transaction });

  const movement = await StockMovement.create(
    {
      restaurantId: params.restaurantId,
      ingredientId: params.ingredientId,
      type: params.type,
      quantity: round3(params.quantitySigned),
      stockAfter,
      relatedOrderId: params.relatedOrderId ?? null,
      relatedOrderItemId: params.relatedOrderItemId ?? null,
      relatedPurchaseOrderId: params.relatedPurchaseOrderId ?? null,
      performedByUserId: params.performedByUserId ?? null,
      notes: params.notes ?? null,
    },
    { transaction },
  );

  if (stockAfter < 0) {
    // eslint-disable-next-line no-console
    console.warn(
      `[inventory] Ingredient "${ingredient.name}" (${ingredient.id}) went negative (${stockAfter} ${ingredient.unit}) ` +
        `after a "${params.type}" movement. Service was NOT blocked - see stockService.ts for the documented policy.`,
    );
  }

  return { ingredient, movement };
}

/**
 * The order<->inventory integration point. See orderService.ts's
 * `updateOrderItemKitchenStatus` for exactly where this is called from and
 * why "preparing" was chosen as the trigger transition.
 *
 * Idempotent by construction: a `sale_deduction` StockMovement row is always
 * created with `relatedOrderItemId` set, so if this is ever somehow invoked
 * twice for the same order item (the state machine itself already prevents
 * this - `preparing` is reachable at most once per item - but this is a
 * belt-and-braces guard against future regressions), the second call is a
 * no-op instead of double-deducting.
 *
 * Items with no recipe configured are simply skipped - not every menu item
 * needs ingredient-level tracking.
 */
export async function deductStockForOrderItem(
  transaction: Transaction,
  restaurantId: string,
  orderItem: OrderItem,
): Promise<void> {
  const alreadyDeducted = await StockMovement.findOne({
    where: { relatedOrderItemId: orderItem.id, type: 'sale_deduction' },
    transaction,
  });
  if (alreadyDeducted) {
    return;
  }

  const recipeLines = await RecipeIngredient.findAll({
    where: { menuItemId: orderItem.menuItemId },
    transaction,
    // Deterministic lock order across all ingredients this process might
    // touch (regardless of which order item/line is processed first)
    // prevents lock-ordering deadlocks between concurrent transactions that
    // both need several of the same ingredients.
    order: [['ingredientId', 'ASC']],
  });

  for (const line of recipeLines) {
    const quantityToDeduct = round3(line.quantityRequired * orderItem.quantity);
    await applyStockMovement(transaction, {
      restaurantId,
      ingredientId: line.ingredientId,
      quantitySigned: -quantityToDeduct,
      type: 'sale_deduction',
      relatedOrderId: orderItem.orderId,
      relatedOrderItemId: orderItem.id,
      notes: `Sale deduction for "${orderItem.itemNameSnapshot}" x${orderItem.quantity}`,
    });
  }
}

export async function listLowStock(restaurantId: string) {
  const ingredients = await Ingredient.findAll({
    where: { restaurantId },
    order: [['name', 'ASC']],
  });
  return ingredients
    .filter((i) => i.currentStock <= i.minStockLevel)
    .map((i) => ({
      id: i.id,
      name: i.name,
      unit: i.unit,
      currentStock: i.currentStock,
      minStockLevel: i.minStockLevel,
    }));
}

export async function adjustStock(
  restaurantId: string,
  ingredientId: string,
  input: { type: 'adjustment' | 'wastage'; quantityDelta: number; notes?: string | null },
  performedByUserId: string | null,
) {
  // Wastage is always a reduction, regardless of the sign the caller sent -
  // this keeps the client-facing "record wastage" form simple (just enter a
  // positive amount wasted) while still respecting the documented sign
  // convention at the storage layer.
  const quantitySigned = input.type === 'wastage' ? -Math.abs(input.quantityDelta) : input.quantityDelta;

  const { ingredient, movement } = await sequelize.transaction(async (transaction) => {
    return applyStockMovement(transaction, {
      restaurantId,
      ingredientId,
      quantitySigned,
      type: input.type,
      performedByUserId,
      notes: input.notes ?? null,
    });
  });

  return { ingredient, movement };
}

export async function listStockMovements(
  restaurantId: string,
  ingredientId: string,
  filters: { type?: StockMovementType } = {},
) {
  const where: Record<string, unknown> = { restaurantId, ingredientId };
  if (filters.type) where.type = filters.type;
  return StockMovement.findAll({ where, order: [['createdAt', 'DESC']] });
}
