import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as errorLogService from '../services/errorLogService';
import type { ErrorLogDeleteQuery, ErrorLogListQuery } from '../validation/errorLogSchemas';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const result = await errorLogService.listErrorLogs(req.params.id, req.query as unknown as ErrorLogListQuery);
  res.status(200).json(result);
});

export const stats = asyncHandler(async (req: Request, res: Response) => {
  const result = await errorLogService.getErrorLogStats(req.params.id);
  res.status(200).json(result);
});

export const removeOld = asyncHandler(async (req: Request, res: Response) => {
  const result = await errorLogService.deleteOldErrorLogs(req.params.id, req.query as unknown as ErrorLogDeleteQuery);
  res.status(200).json(result);
});
