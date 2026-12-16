import { z } from 'zod';

// Reports & Analytics module - every report accepts the same date-range
// query shape (a named preset, or an explicit start/end pair for "custom").
// Validated here; `reportService.resolveDateRange` turns this into concrete
// UTC day boundaries + a list of the individual days in the range (for the
// day-by-day breakdown arrays).
export const REPORT_RANGE_PRESETS = ['today', 'yesterday', 'last7days', 'last30days', 'custom'] as const;
export type ReportRangePreset = (typeof REPORT_RANGE_PRESETS)[number];

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be an ISO date in YYYY-MM-DD format');

export const reportDateRangeQuerySchema = z
  .object({
    range: z.enum(REPORT_RANGE_PRESETS).default('last7days'),
    start: isoDate.optional(),
    end: isoDate.optional(),
  })
  .refine((data) => data.range !== 'custom' || (!!data.start && !!data.end), {
    message: 'start and end (YYYY-MM-DD) are required when range is "custom"',
    path: ['start'],
  });
export type ReportDateRangeQuery = z.infer<typeof reportDateRangeQuerySchema>;

export const REPORT_SORT_BY = ['quantity', 'revenue'] as const;
export type ReportSortBy = (typeof REPORT_SORT_BY)[number];

// Deliberately its own object (not `reportDateRangeQuerySchema.and(...)`) -
// a Zod intersection of two independently-`.refine()`d schemas works but
// loses the clean, single error path a flat object gives on validation
// failure, which matters for the frontend's inline field errors.
export const bestSellersQuerySchema = z
  .object({
    range: z.enum(REPORT_RANGE_PRESETS).default('last7days'),
    start: isoDate.optional(),
    end: isoDate.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(10),
    sortBy: z.enum(REPORT_SORT_BY).default('quantity'),
  })
  .refine((data) => data.range !== 'custom' || (!!data.start && !!data.end), {
    message: 'start and end (YYYY-MM-DD) are required when range is "custom"',
    path: ['start'],
  });
export type BestSellersQuery = z.infer<typeof bestSellersQuerySchema>;

// Item-wise sales - same date-range shape as every other report, plus a
// free-text `search` (matched against the menu item name, case-insensitive)
// and simple offset pagination. Deliberately its own flat object for the
// same reason as `bestSellersQuerySchema` above (a clean single error path
// from `.refine()` on validation failure).
export const itemWiseSalesQuerySchema = z
  .object({
    range: z.enum(REPORT_RANGE_PRESETS).default('last7days'),
    start: isoDate.optional(),
    end: isoDate.optional(),
    search: z.string().trim().max(150).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((data) => data.range !== 'custom' || (!!data.start && !!data.end), {
    message: 'start and end (YYYY-MM-DD) are required when range is "custom"',
    path: ['start'],
  });
export type ItemWiseSalesQuery = z.infer<typeof itemWiseSalesQuerySchema>;
