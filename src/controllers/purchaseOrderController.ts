import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as purchaseOrderService from '../services/purchaseOrderService';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const purchaseOrders = await purchaseOrderService.listPurchaseOrders(req.params.id, {
    status: req.query.status as never,
  });
  res.status(200).json({ purchaseOrders });
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  const purchaseOrder = await purchaseOrderService.getPurchaseOrder(req.params.id, req.params.poId);
  res.status(200).json({ purchaseOrder });
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const purchaseOrder = await purchaseOrderService.createPurchaseOrder(req.params.id, req.body, req.user?.id ?? null);
  res.status(201).json({ purchaseOrder });
});

export const updateStatus = asyncHandler(async (req: Request, res: Response) => {
  const purchaseOrder = await purchaseOrderService.updatePurchaseOrderStatus(
    req.params.id,
    req.params.poId,
    req.body.status,
  );
  res.status(200).json({ purchaseOrder });
});

export const receive = asyncHandler(async (req: Request, res: Response) => {
  const purchaseOrder = await purchaseOrderService.receivePurchaseOrder(
    req.params.id,
    req.params.poId,
    req.user?.id ?? null,
    req.body.receivedDate,
  );
  res.status(200).json({ purchaseOrder });
});
