import { Transaction } from 'sequelize';
import { Customer } from '../models';

/**
 * Repeat-customer lookup by phone, scoped per restaurant (see docs/erd.md -
 * Customer is restaurant-scoped for now). Used by orderService when a
 * customerPhone is supplied: finds the existing Customer row for a repeat
 * visitor, or creates one, so future modules (loyalty, order history by
 * customer) have a stable id to hang off - without ever blocking an order on
 * it (customerName/customerPhone are always also snapshotted directly onto
 * the Order itself, independent of whether a Customer row exists).
 */
export async function findOrCreateCustomer(
  restaurantId: string,
  phone: string,
  name: string | null | undefined,
  transaction: Transaction,
): Promise<Customer> {
  const existing = await Customer.findOne({
    where: { restaurantId, phone },
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (existing) {
    // Keep the name reasonably fresh if the customer gave a new one, without
    // ever overwriting a known name with a blank.
    if (name && name.trim() && existing.name !== name.trim()) {
      existing.name = name.trim();
      await existing.save({ transaction });
    }
    return existing;
  }

  return Customer.create(
    {
      restaurantId,
      phone,
      name: name?.trim() || 'Guest',
      email: null,
    },
    { transaction },
  );
}
