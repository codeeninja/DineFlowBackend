import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as expenseService from '../services/expenseService';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const expenses = await expenseService.listExpenses(req.params.id, {
    category: req.query.category as string | undefined,
  });
  res.status(200).json({ expenses });
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  const expense = await expenseService.getExpense(req.params.id, req.params.expenseId);
  res.status(200).json({ expense });
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const expense = await expenseService.createExpense(req.params.id, req.body, req.user?.id ?? null);
  res.status(201).json({ expense });
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const expense = await expenseService.updateExpense(req.params.id, req.params.expenseId, req.body);
  res.status(200).json({ expense });
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await expenseService.deleteExpense(req.params.id, req.params.expenseId);
  res.status(204).send();
});
