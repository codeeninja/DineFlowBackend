import { z } from 'zod';
import { INGREDIENT_UNITS } from '../models/Ingredient';
import { STOCK_MOVEMENT_TYPES } from '../models/StockMovement';
import { EXPENSE_CATEGORIES } from '../models/Expense';

const uuidSchema = z.string().uuid('Must be a valid UUID');
const moneySchema = z.coerce.number().min(0, 'Must be zero or greater').max(999999.99);
const quantitySchema = z.coerce.number().min(0.001, 'Must be greater than zero').max(9999999.999);

// ---------------------------------------------------------------------------
// Param schemas
// ---------------------------------------------------------------------------

export const restaurantIdParamSchema = z.object({ id: uuidSchema });

export const supplierIdParamSchema = restaurantIdParamSchema.extend({ supplierId: uuidSchema });
export const ingredientIdParamSchema = restaurantIdParamSchema.extend({ ingredientId: uuidSchema });
export const purchaseOrderIdParamSchema = restaurantIdParamSchema.extend({ poId: uuidSchema });
export const expenseIdParamSchema = restaurantIdParamSchema.extend({ expenseId: uuidSchema });
export const menuItemRecipeParamSchema = restaurantIdParamSchema.extend({ itemId: uuidSchema });

// ---------------------------------------------------------------------------
// Suppliers
// ---------------------------------------------------------------------------

export const createSupplierSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
  contactName: z.string().trim().max(150).optional().nullable(),
  phone: z.string().trim().min(1, 'Phone is required').max(20),
  email: z.string().trim().email('Must be a valid email').max(150).optional().nullable().or(z.literal('')),
  address: z.string().trim().max(2000).optional().nullable(),
});
export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;

export const updateSupplierSchema = createSupplierSchema.partial();
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;

// ---------------------------------------------------------------------------
// Ingredients
// ---------------------------------------------------------------------------

export const createIngredientSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
  unit: z.enum(INGREDIENT_UNITS),
  currentStock: z.coerce.number().min(0, 'Must be zero or greater').max(9999999.999).optional().default(0),
  minStockLevel: z.coerce.number().min(0).max(9999999.999).optional().default(0),
  costPerUnit: moneySchema.optional().nullable(),
  supplierId: uuidSchema.optional().nullable(),
});
export type CreateIngredientInput = z.infer<typeof createIngredientSchema>;

export const updateIngredientSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  unit: z.enum(INGREDIENT_UNITS).optional(),
  minStockLevel: z.coerce.number().min(0).max(9999999.999).optional(),
  costPerUnit: moneySchema.optional().nullable(),
  supplierId: uuidSchema.optional().nullable(),
});
export type UpdateIngredientInput = z.infer<typeof updateIngredientSchema>;

// Manual stock adjustments/wastage - `quantityDelta` follows the same sign
// convention as stock_movements.quantity (positive = addition, negative =
// reduction). `type` is restricted to the two manual-entry movement types;
// `purchase` and `sale_deduction` are only ever created by their own
// dedicated flows (PO receiving / order-item kitchen status), never via this
// free-form endpoint.
export const adjustStockSchema = z.object({
  type: z.enum(['adjustment', 'wastage']),
  quantityDelta: z.coerce.number().refine((n) => n !== 0, 'quantityDelta must not be zero'),
  notes: z.string().trim().max(1000).optional().nullable(),
});
export type AdjustStockInput = z.infer<typeof adjustStockSchema>;

export const stockMovementTypeFilterSchema = z.object({
  type: z.enum(STOCK_MOVEMENT_TYPES).optional(),
});

// ---------------------------------------------------------------------------
// Recipe (per menu item)
// ---------------------------------------------------------------------------

export const recipeLineSchema = z.object({
  ingredientId: uuidSchema,
  quantityRequired: quantitySchema,
  unit: z.enum(INGREDIENT_UNITS),
});

export const setRecipeSchema = z.object({
  lines: z.array(recipeLineSchema).max(100),
});
export type SetRecipeInput = z.infer<typeof setRecipeSchema>;

// ---------------------------------------------------------------------------
// Purchase orders
// ---------------------------------------------------------------------------

export const purchaseOrderItemInputSchema = z.object({
  ingredientId: uuidSchema,
  quantity: quantitySchema,
  costPerUnit: moneySchema,
});

export const createPurchaseOrderSchema = z.object({
  supplierId: uuidSchema,
  expectedDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD').optional().nullable(),
  items: z.array(purchaseOrderItemInputSchema).min(1, 'At least one line item is required').max(200),
});
export type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderSchema>;

export const updatePurchaseOrderStatusSchema = z.object({
  status: z.enum(['ordered', 'cancelled']),
});
export type UpdatePurchaseOrderStatusInput = z.infer<typeof updatePurchaseOrderStatusSchema>;

export const receivePurchaseOrderSchema = z.object({
  receivedDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD').optional(),
});
export type ReceivePurchaseOrderInput = z.infer<typeof receivePurchaseOrderSchema>;

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

export const createExpenseSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  category: z.enum(EXPENSE_CATEGORIES),
  amount: moneySchema,
  paidTo: z.string().trim().max(150).optional().nullable(),
  expenseDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
  description: z.string().trim().max(2000).optional().nullable(),
});
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export const updateExpenseSchema = createExpenseSchema.partial();
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;
