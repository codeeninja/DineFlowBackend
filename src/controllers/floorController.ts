import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as floorService from '../services/floorService';

export const listFloors = asyncHandler(async (req: Request, res: Response) => {
  const floors = await floorService.listFloors(req.params.id);
  res.status(200).json({ floors });
});

export const createFloor = asyncHandler(async (req: Request, res: Response) => {
  const floor = await floorService.createFloor(req.params.id, req.body);
  res.status(201).json({ floor });
});

export const updateFloor = asyncHandler(async (req: Request, res: Response) => {
  const floor = await floorService.updateFloor(req.params.id, req.params.floorId, req.body);
  res.status(200).json({ floor });
});

export const deleteFloor = asyncHandler(async (req: Request, res: Response) => {
  await floorService.deleteFloor(req.params.id, req.params.floorId);
  res.status(204).send();
});
