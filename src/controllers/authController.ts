import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import { parseDurationMs } from '../utils/duration';
import { env } from '../config/env';
import * as authService from '../services/authService';
import type { AuthResult } from '../services/authService';

const REFRESH_COOKIE_NAME = 'dineflow_refresh_token';
const REFRESH_COOKIE_PATH = '/api/auth';

function setRefreshCookie(res: Response, refreshToken: string): void {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
    maxAge: parseDurationMs(env.jwt.refreshExpiresIn),
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, { path: REFRESH_COOKIE_PATH });
}

function respondWithAuth(res: Response, status: number, result: AuthResult): void {
  setRefreshCookie(res, result.refreshToken);
  res.status(status).json({ accessToken: result.accessToken, user: result.user });
}

export const register = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.registerRestaurantAndOwner(req.body);
  respondWithAuth(res, 201, result);
});

export const login = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.login(req.body);
  respondWithAuth(res, 200, result);
});

export const refresh = asyncHandler(async (req: Request, res: Response) => {
  const token = req.cookies?.[REFRESH_COOKIE_NAME];
  if (!token) {
    throw ApiError.unauthorized('Missing refresh token');
  }
  const result = await authService.refreshSession(token);
  respondWithAuth(res, 200, result);
});

export const logout = asyncHandler(async (req: Request, res: Response) => {
  const token = req.cookies?.[REFRESH_COOKIE_NAME];
  await authService.logout(token);
  clearRefreshCookie(res);
  res.status(204).send();
});

export const forgotPassword = asyncHandler(async (req: Request, res: Response) => {
  await authService.requestPasswordReset(req.body.email);
  // Always the same generic response, regardless of whether the account exists.
  res.status(200).json({ message: 'If an account with that email exists, a reset link has been sent.' });
});

export const resetPassword = asyncHandler(async (req: Request, res: Response) => {
  await authService.resetPassword(req.body.token, req.body.newPassword);
  res.status(200).json({ message: 'Password has been reset. You can now log in with your new password.' });
});

export const me = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized();
  const user = await authService.getUserWithMemberships(req.user.id);

  const memberships = ((user.get('restaurantMemberships') as unknown[]) || []).map((raw) => {
    const m = raw as { id: string; isActive: boolean; restaurant: { id: string; name: string; slug: string }; role: { id: string; name: string } };
    return {
      restaurant: { id: m.restaurant.id, name: m.restaurant.name, slug: m.restaurant.slug },
      role: { id: m.role.id, name: m.role.name },
      isActive: m.isActive,
    };
  });

  res.status(200).json({ user: user.toSafeJSON(), memberships });
});
