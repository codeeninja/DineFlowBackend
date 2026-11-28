import { Router } from 'express';
import * as publicMenuController from '../controllers/publicMenuController';
import { validateParams } from '../middleware/validate';
import { publicMenuParamSchema } from '../validation/menuSchemas';

const router = Router();

// Deliberately unauthenticated: customers scanning a table's QR code (future
// module) need to read a restaurant's menu without logging in. Scoped by
// restaurant slug or id so one tenant can never see another's data, and only
// active categories / available items are returned.
router.get('/restaurants/:slugOrId/menu', validateParams(publicMenuParamSchema), publicMenuController.getMenu);

export default router;
