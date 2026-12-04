import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as groupOrderService from '../services/groupOrderService';

export const quickJoinOrStart = asyncHandler(async (req: Request, res: Response) => {
  const result = await groupOrderService.quickJoinOrStart(req.params.qrToken, req.body.name);
  res.status(201).json(result);
});

export const startCreateGroup = asyncHandler(async (req: Request, res: Response) => {
  const result = await groupOrderService.startCreateGroup(req.params.qrToken, req.body.name, req.body.phone);
  res.status(201).json(result);
});

export const verifyCreateGroup = asyncHandler(async (req: Request, res: Response) => {
  const result = await groupOrderService.verifyCreateGroup(req.params.qrToken, req.body.otpRequestId, req.body.code);
  res.status(200).json(result);
});

export const startJoinGroup = asyncHandler(async (req: Request, res: Response) => {
  const result = await groupOrderService.startJoinGroup(
    req.params.qrToken,
    req.body.name,
    req.body.phone,
    req.body.groupCode,
  );
  res.status(201).json(result);
});

export const verifyJoinGroup = asyncHandler(async (req: Request, res: Response) => {
  const result = await groupOrderService.verifyJoinGroup(req.params.qrToken, req.body.otpRequestId, req.body.code);
  res.status(200).json(result);
});

export const getParticipants = asyncHandler(async (req: Request, res: Response) => {
  const participantToken = (req.query as { participantToken?: string }).participantToken ?? '';
  const result = await groupOrderService.getParticipantRoster(req.params.qrToken, participantToken);
  res.status(200).json(result);
});

export const getSessionOrders = asyncHandler(async (req: Request, res: Response) => {
  const participantToken = (req.query as { participantToken?: string }).participantToken ?? '';
  const result = await groupOrderService.getSessionOrders(req.params.qrToken, participantToken);
  res.status(200).json(result);
});
