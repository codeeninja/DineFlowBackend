import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import * as shortLinkService from '../services/shortLinkService';

// Deliberately unauthenticated and mounted outside `/api` (see
// server/src/routes/publicShortLinkRoutes.ts) - a real short link
// (`/l/:slug`) is meant to be printed/shared as-is and resolve with a plain
// 302 redirect, not round-trip through the SPA first.
export const redirect = asyncHandler(async (req: Request, res: Response) => {
  const destinationUrl = await shortLinkService.resolveSlugForRedirect(req.params.slug);
  if (!destinationUrl) {
    throw ApiError.notFound('Link not found');
  }
  res.redirect(302, destinationUrl);
});
