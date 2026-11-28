import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as restaurantService from '../services/restaurantService';

export const listRestaurants = asyncHandler(async (_req: Request, res: Response) => {
  const restaurants = await restaurantService.listAllRestaurants();
  res.status(200).json({ restaurants });
});
