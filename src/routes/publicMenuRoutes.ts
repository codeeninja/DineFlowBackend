import { Router } from 'express';
import * as publicMenuController from '../controllers/publicMenuController';
import { validateBody, validateParams } from '../middleware/validate';
import { publicMenuParamSchema, suggestAddonSchema, parseVoiceOrderSchema } from '../validation/menuSchemas';

const router = Router();

// Deliberately unauthenticated: customers scanning a table's QR code (future
// module) need to read a restaurant's menu without logging in. Scoped by
// restaurant slug or id so one tenant can never see another's data, and only
// active categories / available items are returned.
router.get('/restaurants/:slugOrId/menu', validateParams(publicMenuParamSchema), publicMenuController.getMenu);

// AI upsell suggestion shown on the customer cart/review step - public,
// unauthenticated, same access pattern as the menu read above. Nice-to-have:
// degrades to `{ item: null, reason: null }` rather than ever failing the
// request or inventing a non-existent item (see publicMenuService.ts).
router.post(
  '/restaurants/:slugOrId/menu/suggest-addon',
  validateParams(publicMenuParamSchema),
  validateBody(suggestAddonSchema),
  publicMenuController.suggestAddon,
);

// AI voice-order parsing (Web Speech API transcript -> structured items) -
// public, unauthenticated, same access pattern as the menu read above.
router.post(
  '/restaurants/:slugOrId/menu/parse-voice-order',
  validateParams(publicMenuParamSchema),
  validateBody(parseVoiceOrderSchema),
  publicMenuController.parseVoiceOrder,
);

export default router;
