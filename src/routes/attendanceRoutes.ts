import { Router } from 'express';
import * as attendanceController from '../controllers/attendanceController';
import { authenticate } from '../middleware/authenticate';
import { loadRestaurantContext } from '../middleware/restaurantContext';
import { requirePermission } from '../middleware/requirePermission';
import { validateBody, validateParams, validateQuery } from '../middleware/validate';
import {
  restaurantIdParamSchema,
  attendanceDateQuerySchema,
  clockBodySchema,
  markAttendanceSchema,
  attendanceExportQuerySchema,
} from '../validation/attendanceSchemas';

const router = Router();
const authed = [authenticate, loadRestaurantContext];

// Staff Attendance module - a simple, staff-initiated clock-in/clock-out
// system (see server/src/models/AttendanceRecord.ts). Reuses the existing
// `staff.view`/`staff.manage` permissions rather than inventing new ones:
// `staff.view` (owner + manager, per seeders/20260101000001-seed-roles-and-
// permissions.js) covers reading the day's roster and clocking yourself in/
// out (the common case - whoever has access to this page clocking
// themselves in at the start of their shift); `staff.manage` (owner only)
// covers overriding/backfilling someone ELSE's attendance by hand and
// exporting the data, the same bar as adding/editing staff itself.

router.get(
  '/:id/attendance',
  ...authed,
  requirePermission('staff.view'),
  validateParams(restaurantIdParamSchema),
  validateQuery(attendanceDateQuerySchema),
  attendanceController.getRoster,
);

router.post(
  '/:id/attendance/clock-in',
  ...authed,
  requirePermission('staff.view'),
  validateParams(restaurantIdParamSchema),
  validateBody(clockBodySchema),
  attendanceController.clockIn,
);

router.post(
  '/:id/attendance/clock-out',
  ...authed,
  requirePermission('staff.view'),
  validateParams(restaurantIdParamSchema),
  validateBody(clockBodySchema),
  attendanceController.clockOut,
);

router.post(
  '/:id/attendance/mark',
  ...authed,
  requirePermission('staff.manage'),
  validateParams(restaurantIdParamSchema),
  validateBody(markAttendanceSchema),
  attendanceController.mark,
);

router.get(
  '/:id/attendance/export',
  ...authed,
  requirePermission('staff.manage'),
  validateParams(restaurantIdParamSchema),
  validateQuery(attendanceExportQuerySchema),
  attendanceController.exportCsv,
);

export default router;
