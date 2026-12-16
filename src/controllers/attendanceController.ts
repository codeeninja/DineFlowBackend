import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as attendanceService from '../services/attendanceService';
import type { AttendanceDateQuery, AttendanceExportQuery } from '../validation/attendanceSchemas';

export const getRoster = asyncHandler(async (req: Request, res: Response) => {
  const { date } = req.query as unknown as AttendanceDateQuery;
  const roster = await attendanceService.getDailyRoster(req.params.id, date);
  res.status(200).json({ roster });
});

export const clockIn = asyncHandler(async (req: Request, res: Response) => {
  const attendance = await attendanceService.clockIn(req.params.id, req.body.userId);
  res.status(200).json({ attendance });
});

export const clockOut = asyncHandler(async (req: Request, res: Response) => {
  const attendance = await attendanceService.clockOut(req.params.id, req.body.userId);
  res.status(200).json({ attendance });
});

export const mark = asyncHandler(async (req: Request, res: Response) => {
  const attendance = await attendanceService.markAttendance(req.params.id, req.body, req.user!.id);
  res.status(200).json({ attendance });
});

export const exportCsv = asyncHandler(async (req: Request, res: Response) => {
  const { from, to } = req.query as unknown as AttendanceExportQuery;
  const csv = await attendanceService.exportAttendanceCsv(req.params.id, from, to);
  res.status(200);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="attendance-${from}-to-${to}.csv"`);
  res.send(csv);
});
