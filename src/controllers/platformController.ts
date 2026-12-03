import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as restaurantService from '../services/restaurantService';

export const listRestaurants = asyncHandler(async (_req: Request, res: Response) => {
  const restaurants = await restaurantService.listAllRestaurants();
  res.status(200).json({ restaurants });
});

export const createRestaurant = asyncHandler(async (req: Request, res: Response) => {
  const result = await restaurantService.provisionRestaurant(req.body);
  res.status(201).json(result);
});

export const updateRestaurantStatus = asyncHandler(async (req: Request, res: Response) => {
  const restaurant = await restaurantService.setRestaurantActive(req.params.id, req.body.isActive);
  res.status(200).json({ restaurant });
});
