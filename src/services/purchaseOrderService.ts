import { Transaction } from 'sequelize';
import { sequelize, PurchaseOrder, PurchaseOrderItem, Ingredient, Supplier } from '../models';
import type { PurchaseOrderStatus } from '../models/PurchaseOrder';
import { ApiError } from '../utils/ApiError';
import { applyStockMovement } from './stockService';
import type { CreatePurchaseOrderInput } from '../validation/inventorySchemas';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------------------
// PO number generation - same locked-counter discipline as
// orderService.ts's `nextOrderNumber` (see po_number_counters migration).
// ---------------------------------------------------------------------------

async function nextPoNumber(restaurantId: string, transaction: Transaction): Promise<string> {
  await sequelize.query(
    `INSERT INTO po_number_counters (restaurant_id, next_number, created_at, updated_at)
     VALUES (:restaurantId, 1, now(), now())
     ON CONFLICT (restaurant_id) DO NOTHING`,
    { replacements: { restaurantId }, transaction },
  );

  const rows = (await sequelize.query(
    'SELECT next_number FROM po_number_counters WHERE restaurant_id = :restaurantId FOR UPDATE',
    { replacements: { restaurantId }, transaction },
  )) as [Array<{ next_number: number }>, unknown];

  const current = rows[0][0].next_number;

  await sequelize.query(
    'UPDATE po_number_counters SET next_number = :next, updated_at = now() WHERE restaurant_id = :restaurantId',
    { replacements: { restaurantId, next: current + 1 }, transaction },
  );

  return `PO-${String(current).padStart(5, '0')}`;
}

const DEFAULT_INCLUDE = [
  { model: Supplier, as: 'supplier' },
  { model: PurchaseOrderItem, as: 'items', include: [{ model: Ingredient, as: 'ingredient' }] },
];

async function findPoOrThrow(restaurantId: string, poId: string): Promise<PurchaseOrder> {
  const po = await PurchaseOrder.findOne({ where: { id: poId, restaurantId }, include: DEFAULT_INCLUDE });
  if (!po) {
    throw ApiError.notFound('Purchase order not found');
  }
  return po;
}

export async function getPurchaseOrder(restaurantId: string, poId: string) {
  return findPoOrThrow(restaurantId, poId);
}

export async function listPurchaseOrders(restaurantId: string, filters: { status?: PurchaseOrderStatus } = {}) {
  const where: Record<string, unknown> = { restaurantId };
  if (filters.status) where.status = filters.status;
  return PurchaseOrder.findAll({ where, include: DEFAULT_INCLUDE, order: [['createdAt', 'DESC']] });
}

export async function createPurchaseOrder(
  restaurantId: string,
  input: CreatePurchaseOrderInput,
  createdByUserId: string | null,
) {
  const supplier = await Supplier.findOne({ where: { id: input.supplierId, restaurantId } });
  if (!supplier) {
    throw ApiError.badRequest('supplierId does not refer to a supplier in this restaurant');
  }

  const ingredientIds = [...new Set(input.items.map((i) => i.ingredientId))];
  const ingredients = await Ingredient.findAll({ where: { restaurantId, id: ingredientIds } });
  if (ingredients.length !== ingredientIds.length) {
    throw ApiError.badRequest('One or more ingredients do not belong to this restaurant');
  }

  const totalCost = round2(input.items.reduce((sum, item) => sum + item.quantity * item.costPerUnit, 0));

  const poId = await sequelize.transaction(async (transaction) => {
    const poNumber = await nextPoNumber(restaurantId, transaction);

    const po = await PurchaseOrder.create(
      {
        restaurantId,
        supplierId: input.supplierId,
        poNumber,
        status: 'draft',
        expectedDate: input.expectedDate ?? null,
        receivedDate: null,
        totalCost,
        createdByUserId,
      },
      { transaction },
    );

    for (const item of input.items) {
      await PurchaseOrderItem.create(
        {
          purchaseOrderId: po.id,
          ingredientId: item.ingredientId,
          quantity: item.quantity,
          costPerUnit: item.costPerUnit,
        },
        { transaction },
      );
    }

    return po.id;
  });

  return findPoOrThrow(restaurantId, poId);
}

// ---------------------------------------------------------------------------
// Purchase order state machine: draft -> ordered -> received, with
// `cancelled` reachable from draft or ordered. `received` is deliberately
// NOT reachable through this generic transition - only `receivePurchaseOrder`
// below can set it, because receiving has side effects (stock increments +
// stock_movements rows) that a bare status PATCH must never trigger
// implicitly.
// ---------------------------------------------------------------------------

const MANUAL_STATUS_TRANSITIONS: Record<PurchaseOrderStatus, PurchaseOrderStatus[]> = {
  draft: ['ordered', 'cancelled'],
  ordered: ['cancelled'],
  received: [],
  cancelled: [],
};

export async function updatePurchaseOrderStatus(
  restaurantId: string,
  poId: string,
  nextStatus: 'ordered' | 'cancelled',
) {
  await sequelize.transaction(async (transaction) => {
    const po = await PurchaseOrder.findOne({
      where: { id: poId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!po) {
      throw ApiError.notFound('Purchase order not found');
    }

    const allowed = MANUAL_STATUS_TRANSITIONS[po.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw ApiError.badRequest(
        `Cannot transition purchase order status from "${po.status}" to "${nextStatus}". ` +
          `Allowed next statuses: ${allowed.length ? allowed.join(', ') : '(none - terminal status)'}.`,
      );
    }

    po.status = nextStatus;
    await po.save({ transaction });
  });

  return findPoOrThrow(restaurantId, poId);
}

/**
 * Receiving a PO: must currently be `ordered`. In one transaction, for every
 * line item (processed in a deterministic ingredient-id order to avoid
 * lock-ordering deadlocks against concurrent sale deductions/other PO
 * receipts touching overlapping ingredients), increments the ingredient's
 * stock and records a `purchase` stock_movements row - then marks the PO
 * `received`. This is the ONLY path that can increment stock via a purchase
 * order.
 */
export async function receivePurchaseOrder(
  restaurantId: string,
  poId: string,
  userId: string | null,
  receivedDate?: string,
) {
  await sequelize.transaction(async (transaction) => {
    const po = await PurchaseOrder.findOne({
      where: { id: poId, restaurantId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!po) {
      throw ApiError.notFound('Purchase order not found');
    }
    if (po.status !== 'ordered') {
      throw ApiError.conflict(
        `Cannot receive a purchase order that is "${po.status}". It must be "ordered" first.`,
      );
    }

    const items = await PurchaseOrderItem.findAll({
      where: { purchaseOrderId: po.id },
      transaction,
      order: [['ingredientId', 'ASC']],
    });

    for (const item of items) {
      await applyStockMovement(transaction, {
        restaurantId,
        ingredientId: item.ingredientId,
        quantitySigned: item.quantity,
        type: 'purchase',
        relatedPurchaseOrderId: po.id,
        performedByUserId: userId,
        notes: `Received against ${po.poNumber}`,
      });
    }

    po.status = 'received';
    po.receivedDate = receivedDate ?? new Date().toISOString().slice(0, 10);
    await po.save({ transaction });
  });

  return findPoOrThrow(restaurantId, poId);
}
