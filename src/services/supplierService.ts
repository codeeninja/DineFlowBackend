import { Supplier, Ingredient, PurchaseOrder } from '../models';
import { ApiError } from '../utils/ApiError';
import type { CreateSupplierInput, UpdateSupplierInput } from '../validation/inventorySchemas';

export async function listSuppliers(restaurantId: string) {
  return Supplier.findAll({ where: { restaurantId }, order: [['name', 'ASC']] });
}

async function findSupplierOrThrow(restaurantId: string, supplierId: string): Promise<Supplier> {
  const supplier = await Supplier.findOne({ where: { id: supplierId, restaurantId } });
  if (!supplier) {
    throw ApiError.notFound('Supplier not found');
  }
  return supplier;
}

export async function getSupplier(restaurantId: string, supplierId: string) {
  return findSupplierOrThrow(restaurantId, supplierId);
}

function normalizeOptionalEmail(email?: string | null): string | null | undefined {
  if (email === undefined) return undefined;
  if (email === null || email === '') return null;
  return email;
}

export async function createSupplier(restaurantId: string, input: CreateSupplierInput) {
  return Supplier.create({
    restaurantId,
    name: input.name,
    contactName: input.contactName ?? null,
    phone: input.phone,
    email: normalizeOptionalEmail(input.email) ?? null,
    address: input.address ?? null,
  });
}

export async function updateSupplier(restaurantId: string, supplierId: string, input: UpdateSupplierInput) {
  const supplier = await findSupplierOrThrow(restaurantId, supplierId);

  if (input.name !== undefined) supplier.name = input.name;
  if (input.contactName !== undefined) supplier.contactName = input.contactName;
  if (input.phone !== undefined) supplier.phone = input.phone;
  if (input.email !== undefined) supplier.email = normalizeOptionalEmail(input.email) ?? null;
  if (input.address !== undefined) supplier.address = input.address;

  await supplier.save();
  return supplier;
}

export async function deleteSupplier(restaurantId: string, supplierId: string): Promise<void> {
  const supplier = await findSupplierOrThrow(restaurantId, supplierId);

  const [ingredientCount, poCount] = await Promise.all([
    Ingredient.count({ where: { supplierId } }),
    PurchaseOrder.count({ where: { supplierId } }),
  ]);
  if (ingredientCount > 0 || poCount > 0) {
    throw ApiError.conflict(
      'Cannot delete a supplier linked to ingredients or purchase orders. Reassign those first.',
    );
  }

  await supplier.destroy();
}
