import { Router } from 'express';
import * as publicShortLinkController from '../controllers/publicShortLinkController';
import { validateParams } from '../middleware/validate';
import { slugParamSchema } from '../validation/shortLinkSchemas';

const router = Router();

// Mounted directly on the app at `/l` (see app.ts), NOT under `/api` -
// unlike the rest of this API, a short link is meant to be a short,
// shareable, printable URL in its own right (think a QR code on a table
// tent, or a link in an Instagram bio), so it shouldn't carry an API prefix.
// Deliberately unauthenticated, same as publicOrderRoutes.ts.
router.get('/:slug', validateParams(slugParamSchema), publicShortLinkController.redirect);

export default router;
