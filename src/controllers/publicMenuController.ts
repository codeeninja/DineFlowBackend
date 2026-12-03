import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as publicMenuService from '../services/publicMenuService';

export const getMenu = asyncHandler(async (req: Request, res: Response) => {
  const menu = await publicMenuService.getPublicMenu(req.params.slugOrId);
  res.status(200).json(menu);
});

// AI upsell suggestion - public, unauthenticated, nice-to-have. Always
// returns 200; see publicMenuService.suggestAddon for the "degrade to
// nothing rather than invent" guarantees.
export const suggestAddon = asyncHandler(async (req: Request, res: Response) => {
  const result = await publicMenuService.suggestAddon(req.params.slugOrId, req.body.cartItems);
  res.status(200).json(result);
});

// AI voice-order parsing - public, unauthenticated. Returns matched items
// (validated against the real menu) plus any unmatched/ambiguous phrases;
// never adds anything to an order itself - the client shows this as a
// review step the customer confirms.
export const parseVoiceOrder = asyncHandler(async (req: Request, res: Response) => {
  const result = await publicMenuService.parseVoiceOrder(req.params.slugOrId, req.body.transcript);
  res.status(200).json(result);
});
