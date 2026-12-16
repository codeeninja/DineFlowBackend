import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as pageAccessService from '../services/pageAccessService';
import { PAGE_DEFINITIONS } from '../constants/pageAccess';
import type { PageAccessPatchInput } from '../validation/pageAccessSchemas';

/** GET /:id/page-access/me - the authenticated user's own fully-resolved
 * page-access map (`{ pageKey: boolean }`, one entry per known page). This is
 * the one real consumer of the resolution engine in this pass - the client
 * uses it to ADDITIONALLY filter the sidebar, layered on top of navConfig.ts's
 * existing static `roles` check (see client/src/components/layout/Sidebar.tsx). */
export const getMyPageAccess = asyncHandler(async (req: Request, res: Response) => {
  const ctx = req.restaurantContext!;
  const pageAccess = await pageAccessService.resolvePageAccessMap(
    ctx.restaurantId,
    req.user!.id,
    ctx.roleId,
    ctx.roleName,
  );
  res.status(200).json({ pageAccess });
});

/** GET /:id/page-access/roles - the full role x page matrix (defaults merged
 * with any explicit overrides). staff.manage only. */
export const getRoleMatrix = asyncHandler(async (req: Request, res: Response) => {
  const roles = await pageAccessService.getRoleMatrix(req.params.id);
  res.status(200).json({ pages: PAGE_DEFINITIONS, roles });
});

/** PATCH /:id/page-access/roles/:roleId - sets an explicit override for one
 * role/page. staff.manage only. */
export const patchRolePageAccess = asyncHandler(async (req: Request, res: Response) => {
  const { pageKey, isAllowed } = req.body as PageAccessPatchInput;
  const rolePageAccess = await pageAccessService.setRolePageAccess(req.params.id, req.params.roleId, pageKey, isAllowed);
  res.status(200).json({ rolePageAccess });
});

/** GET /:id/page-access/users/:userId - one user's full resolved map plus
 * which pages carry an explicit personal override. staff.manage only. */
export const getUserPageAccess = asyncHandler(async (req: Request, res: Response) => {
  const pageAccess = await pageAccessService.getUserPageAccess(req.params.id, req.params.userId);
  res.status(200).json({ pageAccess });
});

/** PATCH /:id/page-access/users/:userId - sets a personal override.
 * staff.manage only. */
export const patchUserPageAccess = asyncHandler(async (req: Request, res: Response) => {
  const { pageKey, isAllowed } = req.body as PageAccessPatchInput;
  const userPageAccess = await pageAccessService.setUserPageAccess(req.params.id, req.params.userId, pageKey, isAllowed);
  res.status(200).json({ userPageAccess });
});
