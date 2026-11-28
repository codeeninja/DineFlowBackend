import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as publicMenuService from '../services/publicMenuService';

export const getMenu = asyncHandler(async (req: Request, res: Response) => {
  const menu = await publicMenuService.getPublicMenu(req.params.slugOrId);
  res.status(200).json(menu);
});
