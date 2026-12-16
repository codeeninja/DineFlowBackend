import { z } from 'zod';

export const restaurantIdParamSchema = z.object({ id: z.string().uuid('Must be a valid UUID') });

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, 'Must be an ISO date (YYYY-MM-DD or a full ISO timestamp)');

// GET /:id/error-logs - search is a case-insensitive partial match against
// path/errorType/message (see errorLogService.listErrorLogs); from/to bound
// `createdAt` (inclusive). page/pageSize follow the same pagination shape as
// customerSchemas.ts's paginationQuerySchema.
export const errorLogListQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
});
export type ErrorLogListQuery = z.infer<typeof errorLogListQuerySchema>;

// DELETE /:id/error-logs?olderThanDays=30 - defaults to 30 days if omitted.
export const errorLogDeleteQuerySchema = z.object({
  olderThanDays: z.coerce.number().int().min(0).max(3650).optional(),
});
export type ErrorLogDeleteQuery = z.infer<typeof errorLogDeleteQuerySchema>;
