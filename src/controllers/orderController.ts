import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as orderService from '../services/orderService';
import type { OrderStatus } from '../models/Order';

export const listOrders = asyncHandler(async (req: Request, res: Response) => {
  const orders = await orderService.listOrders(req.params.id, { status: req.query.status as OrderStatus | undefined });
  res.status(200).json({ orders });
});

export const getOrder = asyncHandler(async (req: Request, res: Response) => {
  const order = await orderService.getOrder(req.params.id, req.params.orderId);
  res.status(200).json({ order });
});

export const createOrder = asyncHandler(async (req: Request, res: Response) => {
  const order = await orderService.createStaffOrder(req.params.id, req.body, req.user!.id);
  res.status(201).json({ order });
});

export const updateOrderStatus = asyncHandler(async (req: Request, res: Response) => {
  // Permission for a given transition depends on ITS TARGET status (e.g.
  // kitchen.manage for accepted/preparing/ready, orders.manage for
  // served/completed/cancelled) - see orderService's
  // `permissionForStatusTransition`, which is the single source of truth
  // this enforcement defers to, rather than a single static
  // `requirePermission(...)` on the route.
  const order = await orderService.updateOrderStatus(
    req.params.id,
    req.params.orderId,
    req.body.status,
    req.body.cancelReason,
    req.restaurantContext!.permissions,
  );
  res.status(200).json({ order });
});

export const updateItemKitchenStatus = asyncHandler(async (req: Request, res: Response) => {
  const item = await orderService.updateOrderItemKitchenStatus(
    req.params.id,
    req.params.orderId,
    req.params.itemId,
    req.body.kitchenStatus,
  );
  res.status(200).json({ item });
});
