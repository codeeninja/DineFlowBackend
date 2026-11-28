import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as supplierService from '../services/supplierService';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const suppliers = await supplierService.listSuppliers(req.params.id);
  res.status(200).json({ suppliers });
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  const supplier = await supplierService.getSupplier(req.params.id, req.params.supplierId);
  res.status(200).json({ supplier });
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const supplier = await supplierService.createSupplier(req.params.id, req.body);
  res.status(201).json({ supplier });
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const supplier = await supplierService.updateSupplier(req.params.id, req.params.supplierId, req.body);
  res.status(200).json({ supplier });
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await supplierService.deleteSupplier(req.params.id, req.params.supplierId);
  res.status(204).send();
});
