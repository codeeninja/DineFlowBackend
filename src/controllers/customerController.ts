import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as customerService from '../services/customerService';
import type { CustomerSearchQuery, PaginationQuery } from '../validation/customerSchemas';

export const search = asyncHandler(async (req: Request, res: Response) => {
  const result = await customerService.searchCustomers(req.params.id, req.query as unknown as CustomerSearchQuery);
  res.status(200).json(result);
});

export const exportCsv = asyncHandler(async (req: Request, res: Response) => {
  const csv = await customerService.exportCustomersCsv(req.params.id, req.query as unknown as CustomerSearchQuery);
  res.status(200);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="customers.csv"');
  res.send(csv);
});

export const getProfile = asyncHandler(async (req: Request, res: Response) => {
  const result = await customerService.getCustomerProfile(req.params.id, req.params.customerId);
  res.status(200).json(result);
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const customer = await customerService.createCustomerProfile(req.params.id, req.body);
  res.status(201).json({ customer });
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const customer = await customerService.updateCustomerProfile(req.params.id, req.params.customerId, req.body);
  res.status(200).json({ customer });
});

export const listOrders = asyncHandler(async (req: Request, res: Response) => {
  const result = await customerService.listCustomerOrders(
    req.params.id,
    req.params.customerId,
    req.query as unknown as PaginationQuery,
  );
  res.status(200).json(result);
});

export const listFeedback = asyncHandler(async (req: Request, res: Response) => {
  const feedback = await customerService.listCustomerFeedback(req.params.id, req.params.customerId);
  res.status(200).json({ feedback });
});

export const listAllFeedback = asyncHandler(async (req: Request, res: Response) => {
  const feedback = await customerService.listAllRestaurantFeedback(req.params.id);
  res.status(200).json({ feedback });
});

export const createFeedback = asyncHandler(async (req: Request, res: Response) => {
  const feedback = await customerService.createCustomerFeedback(req.params.id, req.params.customerId, req.body);
  res.status(201).json({ feedback });
});
