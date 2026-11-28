import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as publicOrderService from '../services/publicOrderService';

export const getTableInfo = asyncHandler(async (req: Request, res: Response) => {
  const participantToken = (req.query as { participantToken?: string }).participantToken;
  const info = await publicOrderService.getPublicTableInfo(req.params.qrToken, participantToken);
  res.status(200).json(info);
});

export const createOrder = asyncHandler(async (req: Request, res: Response) => {
  const { order } = await publicOrderService.createPublicOrder(req.params.qrToken, req.body);
  res.status(201).json({ order });
});

export const getOrder = asyncHandler(async (req: Request, res: Response) => {
  const order = await publicOrderService.getPublicOrder(req.params.orderId);
  res.status(200).json({ order });
});
