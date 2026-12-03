import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as menuItemService from '../services/menuItemService';
import type { MenuItemListQuery } from '../validation/menuSchemas';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const result = await menuItemService.listMenuItems(req.params.id, req.query as unknown as MenuItemListQuery);
  res.status(200).json(result);
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  const item = await menuItemService.getMenuItem(req.params.id, req.params.itemId);
  res.status(200).json({ item });
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const item = await menuItemService.createMenuItem(req.params.id, req.body);
  res.status(201).json({ item });
});

// AI-assisted description draft (menu.manage). Standalone - not tied to an
// existing item's id - so the create dialog can call it before the item
// exists. Never saves anything; the staff member reviews/edits the returned
// text in the form before submitting create/update as normal.
export const generateDescription = asyncHandler(async (req: Request, res: Response) => {
  const description = await menuItemService.generateMenuItemDescription(req.params.id, req.body);
  res.status(200).json({ description });
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const item = await menuItemService.updateMenuItem(req.params.id, req.params.itemId, req.body);
  res.status(200).json({ item });
});

export const setAvailability = asyncHandler(async (req: Request, res: Response) => {
  const item = await menuItemService.setMenuItemAvailability(req.params.id, req.params.itemId, req.body.isAvailable);
  res.status(200).json({ item });
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await menuItemService.deleteMenuItem(req.params.id, req.params.itemId);
  res.status(204).send();
});

export const addVariant = asyncHandler(async (req: Request, res: Response) => {
  const variant = await menuItemService.addVariant(req.params.id, req.params.itemId, req.body);
  res.status(201).json({ variant });
});

export const updateVariant = asyncHandler(async (req: Request, res: Response) => {
  const variant = await menuItemService.updateVariant(
    req.params.id,
    req.params.itemId,
    req.params.variantId,
    req.body,
  );
  res.status(200).json({ variant });
});

export const removeVariant = asyncHandler(async (req: Request, res: Response) => {
  await menuItemService.removeVariant(req.params.id, req.params.itemId, req.params.variantId);
  res.status(204).send();
});

export const addAddon = asyncHandler(async (req: Request, res: Response) => {
  const addon = await menuItemService.addAddon(req.params.id, req.params.itemId, req.body);
  res.status(201).json({ addon });
});

export const updateAddon = asyncHandler(async (req: Request, res: Response) => {
  const addon = await menuItemService.updateAddon(req.params.id, req.params.itemId, req.params.addonId, req.body);
  res.status(200).json({ addon });
});

export const removeAddon = asyncHandler(async (req: Request, res: Response) => {
  await menuItemService.removeAddon(req.params.id, req.params.itemId, req.params.addonId);
  res.status(204).send();
});
