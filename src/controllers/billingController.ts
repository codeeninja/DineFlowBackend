import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as billingService from '../services/billingService';

export const getInvoice = asyncHandler(async (req: Request, res: Response) => {
  const invoice = await billingService.getInvoice(req.params.id, req.params.orderId);
  res.status(200).json({ invoice });
});

export const generateInvoice = asyncHandler(async (req: Request, res: Response) => {
  const invoice = await billingService.generateInvoice(req.params.id, req.params.orderId, req.body);
  res.status(201).json({ invoice });
});

export const listPayments = asyncHandler(async (req: Request, res: Response) => {
  const payments = await billingService.listPayments(req.params.id, { orderId: req.query.orderId as string | undefined });
  res.status(200).json({ payments });
});

export const getPayment = asyncHandler(async (req: Request, res: Response) => {
  const payment = await billingService.getPayment(req.params.id, req.params.paymentId);
  res.status(200).json({ payment });
});

export const recordPayment = asyncHandler(async (req: Request, res: Response) => {
  const payment = await billingService.recordPayment(req.params.id, req.body, req.user!.id);
  res.status(201).json({ payment });
});

export const refundPayment = asyncHandler(async (req: Request, res: Response) => {
  const result = await billingService.refundPayment(req.params.id, req.params.paymentId, req.body, req.user!.id);
  res.status(201).json(result);
});
