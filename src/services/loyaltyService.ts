import { Transaction, UniqueConstraintError } from 'sequelize';
import { sequelize, Order, Customer, LoyaltyLedger, LoyaltySettings } from '../models';

/**
 * Loyalty accrual rule (documented here - the single source of truth):
 *
 *   Configurable per-restaurant via the Settings module's "Loyalty" tab
 *   (see server/src/services/settingsService.ts's
 *   getLoyaltySettings/updateLoyaltySettings, backed by the
 *   `LoyaltySettings` model/`loyalty_settings` table): points earned =
 *   `floor(order.totalAmount * pointsPerRupee)`, but only when
 *   `pointsEarningEnabled` is true AND `totalAmount >= minOrderAmountToEarn`.
 *   A restaurant that has never opened the Loyalty tab (no row yet) falls
 *   back to `DEFAULT_ACCRUAL_CONFIG` below, which matches the column
 *   defaults declared on the model - accrual behavior is identical whether
 *   or not the row has been created yet.
 *
 *   Awarded the moment an order is BOTH `status = 'completed'` AND
 *   `paymentStatus = 'paid'`. Which of the two becomes true last doesn't
 *   matter - an order can be marked paid before or after being completed;
 *   whichever write makes both conditions true triggers the award.
 *
 * "Exactly once, never duplicated" is enforced by a UNIQUE constraint on
 * `loyalty_ledger.order_id` (see the migration), not by an in-memory flag -
 * so it's safe under concurrent writes/retries/re-fetches.
 *
 * Integration point - why a hook instead of a call inside orderService.ts:
 * the Customer CRM build pass was explicitly told not to edit order-specific
 * files (Order.ts / orderService.ts / orderRoutes.ts - owned by the Orders
 * module), and the Billing module (which will eventually be the thing that
 * sets `paymentStatus = 'paid'`) was being built by a different agent in
 * parallel, so its exact write path couldn't be guessed either. Given that,
 * accrual is wired in two complementary, purely-additive ways that never
 * touch either module's files:
 *
 *   1. A Sequelize `afterSave` INSTANCE hook on the `Order` model
 *      (registered below, at this module's load time). This fires for any
 *      `order.save()` / instance `.update()` - including
 *      orderService.ts's `updateOrderStatus` (status -> completed) and
 *      whatever Billing ends up doing to mark an order paid, AS LONG AS it
 *      saves through a model instance. If that save is inside a
 *      transaction, the hook reuses it via a SAVEPOINT (see
 *      `awardIfEligible` below) so the award is atomic with the triggering
 *      save, and a harmless "already awarded" race can never poison the
 *      caller's outer transaction.
 *   2. A lazy, self-healing reconciliation pass (`reconcileLoyaltyForCustomer`),
 *      run every time a staff member reads a customer's profile (see
 *      customerService.ts's `getCustomerProfile`). Sequelize does NOT run
 *      instance hooks for bulk operations (`Model.update()` /
 *      `Model.destroy()` without `individualHooks: true`), so if some future
 *      write path to Order ever uses a bulk update, hook #1 would silently
 *      miss it - this backstop guarantees eventual correctness regardless of
 *      exactly how any other module chooses to write to Order, without this
 *      module needing to know or guess.
 */
interface AccrualConfig {
  pointsEarningEnabled: boolean;
  pointsPerRupee: number;
  minOrderAmountToEarn: number;
}

// Mirrors the column defaults on the `LoyaltySettings` model
// (server/src/models/LoyaltySettings.ts) exactly - used only as the
// fallback for a restaurant that has no settings row yet (nothing has ever
// written to its `loyalty_settings` row via the Settings UI).
const DEFAULT_ACCRUAL_CONFIG: AccrualConfig = {
  pointsEarningEnabled: true,
  pointsPerRupee: 1,
  minOrderAmountToEarn: 0,
};

async function getAccrualConfig(restaurantId: string): Promise<AccrualConfig> {
  const row = await LoyaltySettings.findOne({ where: { restaurantId } });
  if (!row) return DEFAULT_ACCRUAL_CONFIG;
  return {
    pointsEarningEnabled: row.pointsEarningEnabled,
    pointsPerRupee: row.pointsPerRupee,
    minOrderAmountToEarn: row.minOrderAmountToEarn,
  };
}

function computePoints(totalAmount: number, config: AccrualConfig): number {
  if (totalAmount < config.minOrderAmountToEarn) return 0;
  return Math.floor(totalAmount * config.pointsPerRupee);
}

/**
 * Awards points for one order if (a) it's eligible and (b) it hasn't been
 * awarded already. Safe to call repeatedly/concurrently for the same order -
 * the `loyalty_ledger.order_id` unique constraint makes the second (or
 * simultaneous) caller a no-op.
 *
 * If `existingTransaction` is provided, the ledger insert + points increment
 * run in a SAVEPOINT nested inside it (Sequelize's documented pattern for
 * `sequelize.transaction({ transaction }, ...)`), so an "already awarded"
 * unique-constraint failure only rolls back to the savepoint - it can never
 * abort the caller's own transaction (e.g. orderService's `updateOrderStatus`
 * transaction, reached via the afterSave hook below).
 */
async function awardIfEligible(
  restaurantId: string,
  customerId: string,
  orderId: string,
  totalAmount: number,
  existingTransaction?: Transaction,
  config?: AccrualConfig,
): Promise<void> {
  const resolvedConfig = config ?? (await getAccrualConfig(restaurantId));
  if (!resolvedConfig.pointsEarningEnabled) return;

  const points = computePoints(totalAmount, resolvedConfig);
  if (points <= 0) return;

  const run = async (t: Transaction) => {
    await LoyaltyLedger.create({ restaurantId, customerId, orderId, points }, { transaction: t });
    await Customer.increment('loyaltyPoints', { by: points, where: { id: customerId }, transaction: t });
  };

  try {
    if (existingTransaction) {
      await sequelize.transaction({ transaction: existingTransaction }, run);
    } else {
      await sequelize.transaction(run);
    }
  } catch (err) {
    if (err instanceof UniqueConstraintError) {
      return; // already awarded for this order - exactly the "never duplicated" guarantee.
    }
    throw err;
  }
}

async function reconcileLoyaltyForOrder(order: Order, transaction?: Transaction): Promise<void> {
  if (order.status !== 'completed' || order.paymentStatus !== 'paid') return;
  if (!order.customerId) return; // guest order with no linked Customer profile - nothing to award.
  await awardIfEligible(order.restaurantId, order.customerId, order.id, order.totalAmount, transaction);
}

/**
 * Self-healing backstop: re-checks every completed+paid order this customer
 * has in this restaurant and awards points for any that aren't in the ledger
 * yet. Cheap at this volume (see docs/erd.md's "live aggregate is fine"
 * note) - called from customerService.ts whenever a customer's profile is
 * read, so the loyalty balance a staff member sees is always eventually
 * correct even if hook #1 above was ever bypassed.
 */
export async function reconcileLoyaltyForCustomer(restaurantId: string, customerId: string): Promise<void> {
  const alreadyAwarded = await LoyaltyLedger.findAll({ where: { customerId }, attributes: ['orderId'] });
  const awardedOrderIds = new Set(alreadyAwarded.map((entry) => entry.orderId));

  const eligibleOrders = await Order.findAll({
    where: { restaurantId, customerId, status: 'completed', paymentStatus: 'paid' },
    attributes: ['id', 'restaurantId', 'customerId', 'totalAmount'],
  });

  // Fetched once per call (not once per order) - this restaurant's accrual
  // config can't change mid-loop in a way that matters here, so there's no
  // reason to re-query it for every order.
  const config = await getAccrualConfig(restaurantId);

  for (const order of eligibleOrders) {
    if (awardedOrderIds.has(order.id)) continue;
    await awardIfEligible(restaurantId, customerId, order.id, order.totalAmount, undefined, config);
  }
}

// Registered once, at module-load time (Node caches modules, so this never
// double-registers across the app's lifetime). By the time this line runs,
// the `Order` model is fully initialized (the `import ... from '../models'`
// above forces server/src/models/index.ts to finish executing first), so
// `Order.addHook` attaches to the real, live model.
Order.addHook('afterSave', 'customerLoyaltyAccrual', async (instance: Order, options) => {
  await reconcileLoyaltyForOrder(instance, options.transaction ?? undefined);
});
