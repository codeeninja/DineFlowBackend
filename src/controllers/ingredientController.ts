import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as ingredientService from '../services/ingredientService';
import * as stockService from '../services/stockService';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const ingredients = await ingredientService.listIngredients(req.params.id);
  res.status(200).json({ ingredients });
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  const ingredient = await ingredientService.getIngredient(req.params.id, req.params.ingredientId);
  res.status(200).json({ ingredient });
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const ingredient = await ingredientService.createIngredient(req.params.id, req.body);
  res.status(201).json({ ingredient });
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const ingredient = await ingredientService.updateIngredient(req.params.id, req.params.ingredientId, req.body);
  res.status(200).json({ ingredient });
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await ingredientService.deleteIngredient(req.params.id, req.params.ingredientId);
  res.status(204).send();
});

export const lowStock = asyncHandler(async (req: Request, res: Response) => {
  const ingredients = await stockService.listLowStock(req.params.id);
  res.status(200).json({ ingredients });
});

export const adjustStock = asyncHandler(async (req: Request, res: Response) => {
  const result = await stockService.adjustStock(req.params.id, req.params.ingredientId, req.body, req.user?.id ?? null);
  res.status(201).json({ ingredient: result.ingredient, movement: result.movement });
});

export const listMovements = asyncHandler(async (req: Request, res: Response) => {
  const movements = await stockService.listStockMovements(req.params.id, req.params.ingredientId, {
    type: req.query.type as never,
  });
  res.status(200).json({ movements });
});
