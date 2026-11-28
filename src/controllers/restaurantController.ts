import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as restaurantService from '../services/restaurantService';

export const getStaff = asyncHandler(async (req: Request, res: Response) => {
  const staff = await restaurantService.listStaff(req.params.id);
  res.status(200).json({ staff });
});
