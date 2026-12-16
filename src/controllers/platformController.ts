import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as restaurantService from '../services/restaurantService';
import * as moduleLicensingService from '../services/moduleLicensingService';
import * as organizationService from '../services/organizationService';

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

export const listModuleLicenses = asyncHandler(async (req: Request, res: Response) => {
  const result = await moduleLicensingService.listModuleLicenses(req.params.id);
  res.status(200).json(result);
});

export const updateModuleLicenses = asyncHandler(async (req: Request, res: Response) => {
  const result = await moduleLicensingService.bulkUpdateModuleLicenses(req.params.id, req.body);
  res.status(200).json(result);
});

export const listOrganizations = asyncHandler(async (_req: Request, res: Response) => {
  const organizations = await organizationService.listOrganizations();
  res.status(200).json({ organizations });
});

export const createOrganization = asyncHandler(async (req: Request, res: Response) => {
  const organization = await organizationService.createOrganization(req.body);
  res.status(201).json({ organization });
});

export const getOrganization = asyncHandler(async (req: Request, res: Response) => {
  const organization = await organizationService.getOrganizationById(req.params.id);
  res.status(200).json({ organization });
});

export const updateOrganization = asyncHandler(async (req: Request, res: Response) => {
  const organization = await organizationService.updateOrganization(req.params.id, req.body);
  res.status(200).json({ organization });
});
