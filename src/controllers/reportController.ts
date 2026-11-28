import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as reportService from '../services/reportService';
import type { BestSellersQuery, ReportDateRangeQuery } from '../validation/reportSchemas';

function rangeFromReq(req: Request) {
  return reportService.resolveDateRange(req.query as unknown as ReportDateRangeQuery);
}

export const dailySales = asyncHandler(async (req: Request, res: Response) => {
  const report = await reportService.getDailySales(req.params.id, rangeFromReq(req));
  res.status(200).json({ report });
});

export const dailySalesExport = asyncHandler(async (req: Request, res: Response) => {
  const range = rangeFromReq(req);
  const report = await reportService.getDailySales(req.params.id, range);
  const csv = reportService.dailySalesToCsv(report);
  res.status(200);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="daily-sales-${range.startDate}-to-${range.endDate}.csv"`);
  res.send(csv);
});

export const salesByCategory = asyncHandler(async (req: Request, res: Response) => {
  const report = await reportService.getSalesByCategory(req.params.id, rangeFromReq(req));
  res.status(200).json({ report });
});

export const salesByCategoryExport = asyncHandler(async (req: Request, res: Response) => {
  const range = rangeFromReq(req);
  const report = await reportService.getSalesByCategory(req.params.id, range);
  const csv = reportService.salesByCategoryToCsv(report);
  res.status(200);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="sales-by-category-${range.startDate}-to-${range.endDate}.csv"`,
  );
  res.send(csv);
});

export const bestSellers = asyncHandler(async (req: Request, res: Response) => {
  const range = rangeFromReq(req);
  const report = await reportService.getBestAndWorstSellers(req.params.id, range, req.query as unknown as BestSellersQuery);
  res.status(200).json({ report });
});

export const paymentMethodBreakdown = asyncHandler(async (req: Request, res: Response) => {
  const report = await reportService.getPaymentMethodBreakdown(req.params.id, rangeFromReq(req));
  res.status(200).json({ report });
});

export const tableOccupancy = asyncHandler(async (req: Request, res: Response) => {
  const report = await reportService.getTableOccupancy(req.params.id, rangeFromReq(req));
  res.status(200).json({ report });
});

export const orderCancellationAnalysis = asyncHandler(async (req: Request, res: Response) => {
  const report = await reportService.getOrderCancellationAnalysis(req.params.id, rangeFromReq(req));
  res.status(200).json({ report });
});

export const inventoryConsumption = asyncHandler(async (req: Request, res: Response) => {
  const report = await reportService.getInventoryConsumption(req.params.id, rangeFromReq(req));
  res.status(200).json({ report });
});
