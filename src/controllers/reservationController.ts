import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as reservationService from '../services/reservationService';

export const listReservations = asyncHandler(async (req: Request, res: Response) => {
  const { date, status } = req.query;
  const reservations = await reservationService.listReservations(req.params.id, {
    date: typeof date === 'string' ? date : undefined,
    status: typeof status === 'string' ? status : undefined,
  });
  res.status(200).json({ reservations });
});

export const createReservation = asyncHandler(async (req: Request, res: Response) => {
  const reservation = await reservationService.createReservation(req.params.id, req.body);
  res.status(201).json({ reservation });
});

export const updateReservation = asyncHandler(async (req: Request, res: Response) => {
  const reservation = await reservationService.updateReservation(req.params.id, req.params.reservationId, req.body);
  res.status(200).json({ reservation });
});

export const cancelReservation = asyncHandler(async (req: Request, res: Response) => {
  const reservation = await reservationService.cancelReservation(req.params.id, req.params.reservationId);
  res.status(200).json({ reservation });
});

export const seatReservation = asyncHandler(async (req: Request, res: Response) => {
  const result = await reservationService.seatReservation(
    req.params.id,
    req.params.reservationId,
    req.body.tableId,
    req.user?.id ?? null,
  );
  res.status(200).json(result);
});
