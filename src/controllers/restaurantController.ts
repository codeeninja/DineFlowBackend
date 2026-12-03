import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as restaurantService from '../services/restaurantService';

export const getStaff = asyncHandler(async (req: Request, res: Response) => {
  const staff = await restaurantService.listStaff(req.params.id);
  res.status(200).json({ staff });
});

export const addStaff = asyncHandler(async (req: Request, res: Response) => {
  const staff = await restaurantService.addStaffMember(req.params.id, req.body);
  res.status(201).json({ staff });
});

export const updateStaff = asyncHandler(async (req: Request, res: Response) => {
  const staff = await restaurantService.updateStaffMember(req.params.id, req.params.userId, req.body);
  res.status(200).json({ staff });
});
