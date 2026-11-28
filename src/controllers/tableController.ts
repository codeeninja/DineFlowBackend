import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as tableService from '../services/tableService';

export const listTables = asyncHandler(async (req: Request, res: Response) => {
  const tables = await tableService.listTables(req.params.id);
  res.status(200).json({ tables });
});

export const getTable = asyncHandler(async (req: Request, res: Response) => {
  const table = await tableService.getTable(req.params.id, req.params.tableId);
  res.status(200).json({ table });
});

export const createTable = asyncHandler(async (req: Request, res: Response) => {
  const table = await tableService.createTable(req.params.id, req.body);
  res.status(201).json({ table });
});

export const updateTable = asyncHandler(async (req: Request, res: Response) => {
  const table = await tableService.updateTable(req.params.id, req.params.tableId, req.body);
  res.status(200).json({ table });
});

export const deleteTable = asyncHandler(async (req: Request, res: Response) => {
  await tableService.deleteTable(req.params.id, req.params.tableId);
  res.status(204).send();
});

export const updateTableStatus = asyncHandler(async (req: Request, res: Response) => {
  const table = await tableService.updateTableStatus(req.params.id, req.params.tableId, req.body.status);
  res.status(200).json({ table });
});

export const getQrInfo = asyncHandler(async (req: Request, res: Response) => {
  const qr = await tableService.getQrInfo(req.params.id, req.params.tableId);
  res.status(200).json({ qr });
});

export const listSessions = asyncHandler(async (req: Request, res: Response) => {
  const sessions = await tableService.listSessions(req.params.id, req.params.tableId);
  res.status(200).json({ sessions });
});

export const openSession = asyncHandler(async (req: Request, res: Response) => {
  // Staff-opened sessions record who opened them; a future QR self-service
  // ordering flow (unauthenticated customer) would call this same service
  // function with `openedBy: null`.
  const session = await tableService.openSession(req.params.id, req.params.tableId, req.user?.id ?? null);
  res.status(201).json({ session });
});

export const closeSession = asyncHandler(async (req: Request, res: Response) => {
  const session = await tableService.closeSession(req.params.id, req.params.tableId, req.params.sessionId);
  res.status(200).json({ session });
});
