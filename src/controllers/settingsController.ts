import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as settingsService from '../services/settingsService';

export const getProfile = asyncHandler(async (req: Request, res: Response) => {
  const restaurant = await settingsService.getRestaurantProfile(req.params.id);
  res.status(200).json({ restaurant });
});

export const updateProfile = asyncHandler(async (req: Request, res: Response) => {
  const restaurant = await settingsService.updateRestaurantProfile(req.params.id, req.body);
  res.status(200).json({ restaurant });
});

export const listPaymentMethods = asyncHandler(async (req: Request, res: Response) => {
  const paymentMethods = await settingsService.listPaymentMethods(req.params.id);
  res.status(200).json({ paymentMethods });
});

export const updatePaymentMethod = asyncHandler(async (req: Request, res: Response) => {
  const paymentMethod = await settingsService.updatePaymentMethod(
    req.params.id,
    req.params.paymentMethodId,
    req.body,
  );
  res.status(200).json({ paymentMethod });
});

export const listBranches = asyncHandler(async (req: Request, res: Response) => {
  const branches = await settingsService.listBranches(req.params.id);
  res.status(200).json({ branches });
});

export const createBranch = asyncHandler(async (req: Request, res: Response) => {
  const branch = await settingsService.createBranch(req.params.id, req.body);
  res.status(201).json({ branch });
});

export const updateBranch = asyncHandler(async (req: Request, res: Response) => {
  const branch = await settingsService.updateBranch(req.params.id, req.params.branchId, req.body);
  res.status(200).json({ branch });
});

export const deleteBranch = asyncHandler(async (req: Request, res: Response) => {
  await settingsService.deleteBranch(req.params.id, req.params.branchId);
  res.status(204).send();
});

export const getLoyaltySettings = asyncHandler(async (req: Request, res: Response) => {
  const loyaltySettings = await settingsService.getLoyaltySettings(req.params.id);
  res.status(200).json({ loyaltySettings });
});

export const updateLoyaltySettings = asyncHandler(async (req: Request, res: Response) => {
  const loyaltySettings = await settingsService.updateLoyaltySettings(req.params.id, req.body);
  res.status(200).json({ loyaltySettings });
});
