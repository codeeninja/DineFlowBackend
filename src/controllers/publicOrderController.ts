import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as publicOrderService from '../services/publicOrderService';

export const getTableInfo = asyncHandler(async (req: Request, res: Response) => {
  const info = await publicOrderService.getPublicTableInfo(req.params.qrToken);
  res.status(200).json(info);
});

export const createOrder = asyncHandler(async (req: Request, res: Response) => {
  const { order, guestToken } = await publicOrderService.createPublicOrder(req.params.qrToken, req.body);
  res.status(201).json({ order, guestToken });
});

export const getOrder = asyncHandler(async (req: Request, res: Response) => {
  const order = await publicOrderService.getPublicOrder(req.params.orderId);
  res.status(200).json({ order });
});
