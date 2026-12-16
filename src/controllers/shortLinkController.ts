import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as shortLinkService from '../services/shortLinkService';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const links = await shortLinkService.listShortLinks(req.params.id);
  res.status(200).json({ links });
});

export const stats = asyncHandler(async (req: Request, res: Response) => {
  const stats = await shortLinkService.getShortLinkStats(req.params.id);
  res.status(200).json(stats);
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const link = await shortLinkService.createShortLink(req.params.id, req.user?.id ?? null, req.body);
  res.status(201).json({ link });
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const link = await shortLinkService.updateShortLink(req.params.id, req.params.linkId, req.body);
  res.status(200).json({ link });
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await shortLinkService.deleteShortLink(req.params.id, req.params.linkId);
  res.status(204).send();
});
