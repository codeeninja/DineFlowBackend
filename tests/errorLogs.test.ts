import { randomUUID } from 'crypto';
import { Request, Response } from 'express';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { errorHandler } from '../src/middleware/errorHandler';
import { recordError } from '../src/services/errorLogService';
import { ApiError } from '../src/utils/ApiError';
import { ServerErrorLog } from '../src/models';

const app = createApp();

async function login(email: string, password: string) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

async function restaurantIdFor(token: string) {
  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  expect(me.status).toBe(200);
  return me.body.memberships[0].restaurant.id as string;
}

async function registerRestaurant(label: string) {
  const email = `${label}-${randomUUID()}@example.com`;
  const res = await request(app).post('/api/auth/register').send({
    restaurantName: `${label} Restaurant`,
    ownerName: `${label} Owner`,
    email,
    password: 'Str0ngPassword!',
  });
  expect(res.status).toBe(201);
  const token = res.body.accessToken as string;
  const restaurantId = await restaurantIdFor(token);
  return { token, restaurantId };
}

async function addWaiter(ownerToken: string, restaurantId: string) {
  const email = `waiter-${randomUUID()}@example.com`;
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/staff`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ name: 'Test Waiter', email, password: 'Str0ngPassword!', roleName: 'waiter' });
  expect(res.status).toBe(201);
  return login(email, 'Str0ngPassword!');
}

/** Fakes just enough of Request/Response for errorHandler's own logic. */
function fakeReqRes(restaurantId: string | null, overrides: Partial<Request> = {}) {
  const req = {
    method: 'GET',
    originalUrl: `/api/restaurants/${restaurantId ?? 'unknown'}/widgets`,
    params: restaurantId ? { id: restaurantId } : {},
    ...overrides,
  } as unknown as Request;

  let statusCode = 0;
  let body: unknown;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;

  return { req, res, getStatus: () => statusCode, getBody: () => body };
}

/** Polls until `check` returns a truthy value, or fails after the timeout - needed because
 * errorHandler fires `recordError` without awaiting it (fire-and-forget by design). */
async function waitFor<T>(check: () => Promise<T | null | undefined | false>, timeoutMs = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const result = await check();
    if (result) return result;
    if (Date.now() - start > timeoutMs) throw new Error('waitFor: timed out');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe('System Error Monitor', () => {
  let ownerToken: string;
  let restaurantId: string;
  let waiterToken: string;

  beforeAll(async () => {
    const reg = await registerRestaurant('ErrorLogs');
    ownerToken = reg.token;
    restaurantId = reg.restaurantId;
    waiterToken = await addWaiter(ownerToken, restaurantId);
  });

  describe('recordError (persistence)', () => {
    it('persists an unhandled error with the right fields', async () => {
      const marker = `boom-${randomUUID()}`;
      const err = new TypeError(marker);

      await recordError({ method: 'POST', originalUrl: `/api/restaurants/${restaurantId}/widgets` }, restaurantId, 500, err);

      const row = await ServerErrorLog.findOne({ where: { message: marker } });
      expect(row).not.toBeNull();
      expect(row!.restaurantId).toBe(restaurantId);
      expect(row!.method).toBe('POST');
      expect(row!.path).toBe(`/api/restaurants/${restaurantId}/widgets`);
      expect(row!.statusCode).toBe(500);
      expect(row!.errorType).toBe('TypeError');
      expect(row!.message).toBe(marker);
      expect(row!.stack).toContain('TypeError');
    });

    it('persists with a null restaurantId when none could be resolved (e.g. an auth failure)', async () => {
      const marker = `no-tenant-${randomUUID()}`;
      await recordError({ method: 'GET', originalUrl: '/api/auth/me' }, null, 500, new Error(marker));

      const row = await ServerErrorLog.findOne({ where: { message: marker } });
      expect(row).not.toBeNull();
      expect(row!.restaurantId).toBeNull();
    });
  });

  describe('errorHandler gating', () => {
    it('persists a genuinely unhandled (non-ApiError, non-ZodError) error', async () => {
      const marker = `unhandled-${randomUUID()}`;
      const { req, res, getStatus } = fakeReqRes(restaurantId);

      errorHandler(new RangeError(marker), req, res, () => {});

      expect(getStatus()).toBe(500);
      const row = await waitFor(() => ServerErrorLog.findOne({ where: { message: marker } }));
      expect(row.errorType).toBe('RangeError');
      expect(row.restaurantId).toBe(restaurantId);
      expect(row.statusCode).toBe(500);
    });

    it('persists a 500-status ApiError (a real backend bug)', async () => {
      const marker = `api-500-${randomUUID()}`;
      const { req, res, getStatus } = fakeReqRes(restaurantId);

      errorHandler(ApiError.internal(marker), req, res, () => {});

      expect(getStatus()).toBe(500);
      const row = await waitFor(() => ServerErrorLog.findOne({ where: { message: marker } }));
      expect(row.errorType).toBe('ApiError');
      expect(row.statusCode).toBe(500);
    });

    it('does NOT persist a 400 ApiError (routine validation failure)', async () => {
      const marker = `api-400-${randomUUID()}`;
      const { req, res, getStatus } = fakeReqRes(restaurantId);

      errorHandler(ApiError.badRequest(marker), req, res, () => {});

      expect(getStatus()).toBe(400);
      // Give any (incorrect) fire-and-forget write a chance to land before asserting absence.
      await new Promise((resolve) => setTimeout(resolve, 150));
      const row = await ServerErrorLog.findOne({ where: { message: marker } });
      expect(row).toBeNull();
    });

    it('does NOT persist a 404 ApiError (routine not-found)', async () => {
      const marker = `api-404-${randomUUID()}`;
      const { req, res, getStatus } = fakeReqRes(restaurantId);

      errorHandler(ApiError.notFound(marker), req, res, () => {});

      expect(getStatus()).toBe(404);
      await new Promise((resolve) => setTimeout(resolve, 150));
      const row = await ServerErrorLog.findOne({ where: { message: marker } });
      expect(row).toBeNull();
    });
  });

  describe('GET /api/restaurants/:id/error-logs', () => {
    beforeAll(async () => {
      // Seed a handful of known rows directly (faster/more deterministic than
      // driving them all through errorHandler's fire-and-forget path).
      await ServerErrorLog.bulkCreate([
        {
          restaurantId,
          method: 'GET',
          path: '/api/restaurants/x/orders',
          statusCode: 500,
          errorType: 'SequelizeDatabaseError',
          message: 'connection terminated unexpectedly',
          stack: null,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
        },
        {
          restaurantId,
          method: 'POST',
          path: '/api/restaurants/x/payments',
          statusCode: 500,
          errorType: 'TypeError',
          message: 'Cannot read properties of undefined',
          stack: null,
          createdAt: new Date('2026-06-01T00:00:00.000Z'),
        },
        {
          restaurantId,
          method: 'GET',
          path: '/api/restaurants/x/reports',
          statusCode: 500,
          errorType: 'TypeError',
          message: 'something else entirely',
          stack: null,
          createdAt: new Date('2026-06-02T00:00:00.000Z'),
        },
      ]);
    });

    it('owner can list error logs for their restaurant', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.errorLogs.length).toBeGreaterThanOrEqual(3);
      expect(res.body.pagination.page).toBe(1);
      expect(res.body.pagination.pageSize).toBe(50);
    });

    it('search matches errorType/path/message case-insensitively', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs`)
        .query({ search: 'sequelizedatabase' })
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.errorLogs).toHaveLength(1);
      expect(res.body.errorLogs[0].errorType).toBe('SequelizeDatabaseError');
    });

    it('filters by date range (from/to)', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs`)
        .query({ from: '2026-05-01', to: '2026-06-02T23:59:59.000Z' })
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      const messages = res.body.errorLogs.map((row: { message: string }) => row.message);
      expect(messages).toContain('Cannot read properties of undefined');
      expect(messages).toContain('something else entirely');
      expect(messages).not.toContain('connection terminated unexpectedly');
    });

    it('paginates with page/pageSize', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs`)
        .query({ page: 1, pageSize: 2 })
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.errorLogs).toHaveLength(2);
      expect(res.body.pagination.pageSize).toBe(2);
      expect(res.body.pagination.totalPages).toBeGreaterThanOrEqual(2);
    });

    it('a waiter (no restaurant.manage) is forbidden', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs`)
        .set('Authorization', `Bearer ${waiterToken}`);

      expect(res.status).toBe(403);
    });
  });

  describe('GET /api/restaurants/:id/error-logs/stats', () => {
    it('computes errorsLast24h, lastErrorAt and mostCommonErrorType', async () => {
      // The earlier describe block's beforeAll seeded 2 'TypeError' rows
      // against this same restaurantId - seed 3 'StatsType' rows (not 2) so
      // this test's expected "most common" type has an unambiguous majority
      // rather than tying with that pre-existing data.
      const now = new Date();
      await ServerErrorLog.bulkCreate([
        {
          restaurantId,
          method: 'GET',
          path: '/api/restaurants/x/a',
          statusCode: 500,
          errorType: 'StatsType',
          message: 'recent #1',
          stack: null,
          createdAt: now,
        },
        {
          restaurantId,
          method: 'GET',
          path: '/api/restaurants/x/b',
          statusCode: 500,
          errorType: 'StatsType',
          message: 'recent #2',
          stack: null,
          createdAt: now,
        },
        {
          restaurantId,
          method: 'GET',
          path: '/api/restaurants/x/c',
          statusCode: 500,
          errorType: 'StatsType',
          message: 'recent #3',
          stack: null,
          createdAt: now,
        },
      ]);

      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs/stats`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.errorsLast24h).toBeGreaterThanOrEqual(2);
      expect(res.body.lastErrorAt).not.toBeNull();
      expect(res.body.mostCommonErrorType).toBe('StatsType');
    });

    it('a waiter (no restaurant.manage) is forbidden', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/error-logs/stats`)
        .set('Authorization', `Bearer ${waiterToken}`);

      expect(res.status).toBe(403);
    });
  });

  describe('DELETE /api/restaurants/:id/error-logs', () => {
    it('owner can clear logs older than N days, leaving recent ones intact', async () => {
      const oldMarker = `old-${randomUUID()}`;
      const recentMarker = `recent-${randomUUID()}`;

      await ServerErrorLog.bulkCreate([
        {
          restaurantId,
          method: 'GET',
          path: '/x',
          statusCode: 500,
          errorType: 'Old',
          message: oldMarker,
          stack: null,
          createdAt: new Date('2020-01-01T00:00:00.000Z'),
        },
        {
          restaurantId,
          method: 'GET',
          path: '/x',
          statusCode: 500,
          errorType: 'Recent',
          message: recentMarker,
          stack: null,
          createdAt: new Date(),
        },
      ]);

      const res = await request(app)
        .delete(`/api/restaurants/${restaurantId}/error-logs`)
        .query({ olderThanDays: 30 })
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.deleted).toBeGreaterThanOrEqual(1);

      const oldRow = await ServerErrorLog.findOne({ where: { message: oldMarker } });
      const recentRow = await ServerErrorLog.findOne({ where: { message: recentMarker } });
      expect(oldRow).toBeNull();
      expect(recentRow).not.toBeNull();
    });

    it('a waiter (no restaurant.manage) is forbidden', async () => {
      const res = await request(app)
        .delete(`/api/restaurants/${restaurantId}/error-logs`)
        .set('Authorization', `Bearer ${waiterToken}`);

      expect(res.status).toBe(403);
    });
  });
});
