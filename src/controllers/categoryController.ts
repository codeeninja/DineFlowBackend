import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as categoryService from '../services/categoryService';
import type { DeleteCategoryQuery } from '../validation/menuSchemas';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const categories = await categoryService.listCategories(req.params.id);
  res.status(200).json({ categories });
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const category = await categoryService.createCategory(req.params.id, req.body);
  res.status(201).json({ category });
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const category = await categoryService.updateCategory(req.params.id, req.params.categoryId, req.body);
  res.status(200).json({ category });
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await categoryService.deleteCategory(req.params.id, req.params.categoryId, req.query as unknown as DeleteCategoryQuery);
  res.status(204).send();
});

export const reorder = asyncHandler(async (req: Request, res: Response) => {
  const categories = await categoryService.reorderCategories(req.params.id, req.body);
  res.status(200).json({ categories });
});
