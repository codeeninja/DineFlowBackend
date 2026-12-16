import { z } from 'zod';
import { restaurantIdParamSchema } from './staffSchemas';

export { restaurantIdParamSchema };

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be an ISO date in YYYY-MM-DD format');
const uuidSchema = z.string().uuid('Must be a valid UUID');

// GET /:id/attendance?date=YYYY-MM-DD - defaults to today (resolved server-side
// in attendanceService, not here, so "today" reflects the server's clock at
// request time rather than whatever was valid when this module loaded).
export const attendanceDateQuerySchema = z.object({
  date: isoDate.optional(),
});
export type AttendanceDateQuery = z.infer<typeof attendanceDateQuerySchema>;

export const clockBodySchema = z.object({
  userId: uuidSchema,
});
export type ClockBodyInput = z.infer<typeof clockBodySchema>;

// Manager override: at least one of clockInAt/clockOutAt must be supplied -
// an empty override is a no-op that shouldn't produce a 200 as if it changed
// something.
export const markAttendanceSchema = z
  .object({
    userId: uuidSchema,
    date: isoDate,
    clockInAt: z.coerce.date().optional(),
    clockOutAt: z.coerce.date().optional(),
  })
  .refine((data) => data.clockInAt !== undefined || data.clockOutAt !== undefined, {
    message: 'Provide clockInAt and/or clockOutAt to mark',
    path: ['clockInAt'],
  });
export type MarkAttendanceInput = z.infer<typeof markAttendanceSchema>;

export const attendanceExportQuerySchema = z
  .object({
    from: isoDate,
    to: isoDate,
  })
  .refine((data) => data.from <= data.to, {
    message: '"from" must be on or before "to"',
    path: ['from'],
  });
export type AttendanceExportQuery = z.infer<typeof attendanceExportQuerySchema>;
