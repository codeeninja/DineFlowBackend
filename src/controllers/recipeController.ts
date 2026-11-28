import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as recipeService from '../services/recipeService';

export const get = asyncHandler(async (req: Request, res: Response) => {
  const lines = await recipeService.getRecipe(req.params.id, req.params.itemId);
  res.status(200).json({ lines });
});

export const set = asyncHandler(async (req: Request, res: Response) => {
  const lines = await recipeService.setRecipe(req.params.id, req.params.itemId, req.body);
  res.status(200).json({ lines });
});
