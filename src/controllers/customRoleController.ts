import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as customRoleService from '../services/customRoleService';

export const getPermissionsCatalog = asyncHandler(async (_req: Request, res: Response) => {
  const permissions = await customRoleService.getPermissionsCatalog();
  res.status(200).json({ permissions });
});

export const listCustomRoles = asyncHandler(async (req: Request, res: Response) => {
  const roles = await customRoleService.listCustomRoles(req.params.id);
  res.status(200).json({ roles });
});

export const createCustomRole = asyncHandler(async (req: Request, res: Response) => {
  const role = await customRoleService.createCustomRole(req.params.id, req.body);
  res.status(201).json({ role });
});

export const updateCustomRole = asyncHandler(async (req: Request, res: Response) => {
  const role = await customRoleService.updateCustomRole(req.params.id, req.params.roleId, req.body);
  res.status(200).json({ role });
});

export const deleteCustomRole = asyncHandler(async (req: Request, res: Response) => {
  await customRoleService.deleteCustomRole(req.params.id, req.params.roleId);
  res.status(204).send();
});

export const listAssignableRoles = asyncHandler(async (req: Request, res: Response) => {
  const roles = await customRoleService.listAssignableRoles(req.params.id);
  res.status(200).json({ roles });
});
