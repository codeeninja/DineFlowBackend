import { Expense } from '../models';
import { ApiError } from '../utils/ApiError';
import type { CreateExpenseInput, UpdateExpenseInput } from '../validation/inventorySchemas';

export async function listExpenses(
  restaurantId: string,
  filters: { category?: string; from?: string; to?: string } = {},
) {
  const where: Record<string, unknown> = { restaurantId };
  if (filters.category) where.category = filters.category;
  return Expense.findAll({ where, order: [['expenseDate', 'DESC']] });
}

async function findExpenseOrThrow(restaurantId: string, expenseId: string): Promise<Expense> {
  const expense = await Expense.findOne({ where: { id: expenseId, restaurantId } });
  if (!expense) {
    throw ApiError.notFound('Expense not found');
  }
  return expense;
}

export async function getExpense(restaurantId: string, expenseId: string) {
  return findExpenseOrThrow(restaurantId, expenseId);
}

export async function createExpense(restaurantId: string, input: CreateExpenseInput, addedByUserId: string | null) {
  return Expense.create({
    restaurantId,
    title: input.title,
    category: input.category,
    amount: input.amount,
    paidTo: input.paidTo ?? null,
    expenseDate: input.expenseDate,
    description: input.description ?? null,
    addedByUserId,
  });
}

export async function updateExpense(restaurantId: string, expenseId: string, input: UpdateExpenseInput) {
  const expense = await findExpenseOrThrow(restaurantId, expenseId);

  if (input.title !== undefined) expense.title = input.title;
  if (input.category !== undefined) expense.category = input.category;
  if (input.amount !== undefined) expense.amount = input.amount;
  if (input.paidTo !== undefined) expense.paidTo = input.paidTo;
  if (input.expenseDate !== undefined) expense.expenseDate = input.expenseDate;
  if (input.description !== undefined) expense.description = input.description;

  await expense.save();
  return expense;
}

export async function deleteExpense(restaurantId: string, expenseId: string): Promise<void> {
  const expense = await findExpenseOrThrow(restaurantId, expenseId);
  await expense.destroy();
}
