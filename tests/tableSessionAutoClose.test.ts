import { randomUUID } from 'crypto';
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { TableSession } from '../src/models';
import { autoCloseStaleTableSessions } from '../src/services/tableSessionAutoClose';
import { env } from '../src/config/env';

const app = createApp();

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

async function createFloor(token: string, restaurantId: string) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/floors`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'Ground Floor' });
  expect(res.status).toBe(201);
  return res.body.floor;
}

async function createTable(token: string, restaurantId: string, floorId: string) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/tables`)
    .set('Authorization', `Bearer ${token}`)
    .send({ floorId, tableNumber: `T-${randomUUID()}`, capacity: 4 });
  expect(res.status).toBe(201);
  return res.body.table;
}

async function openSession(token: string, restaurantId: string, tableId: string) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/tables/${tableId}/sessions`)
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(201);
  return res.body.session;
}

describe('Table session auto-close (stale sessions past the configured hour limit)', () => {
  it('auto-closes a session opened past the limit, flipping the table to awaiting_cleaning', async () => {
    const owner = await registerRestaurant('AutoCloseStale');
    const floor = await createFloor(owner.token, owner.restaurantId);
    const table = await createTable(owner.token, owner.restaurantId, floor.id);
    const session = await openSession(owner.token, owner.restaurantId, table.id);

    // Backdate openedAt past the configured limit - directly via the model,
    // since there's no legitimate API to fabricate an old session.
    const staleOpenedAt = new Date(Date.now() - (env.tableSessionAutoClose.maxHours + 1) * 60 * 60 * 1000);
    await TableSession.update({ openedAt: staleOpenedAt }, { where: { id: session.id } });

    const closedCount = await autoCloseStaleTableSessions();
    expect(closedCount).toBeGreaterThanOrEqual(1);

    const refetched = await TableSession.findByPk(session.id);
    expect(refetched!.status).toBe('closed');

    const tableRes = await request(app)
      .get(`/api/restaurants/${owner.restaurantId}/tables/${table.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(tableRes.body.table.status).toBe('awaiting_cleaning');
  });

  it('leaves a recently-opened session (well under the limit) untouched', async () => {
    const owner = await registerRestaurant('AutoCloseRecent');
    const floor = await createFloor(owner.token, owner.restaurantId);
    const table = await createTable(owner.token, owner.restaurantId, floor.id);
    const session = await openSession(owner.token, owner.restaurantId, table.id);

    await autoCloseStaleTableSessions();

    const refetched = await TableSession.findByPk(session.id);
    expect(refetched!.status).toBe('active');
  });

  it('is a no-op the second time it runs for an already-closed session (no error, no double-processing)', async () => {
    const owner = await registerRestaurant('AutoCloseIdempotent');
    const floor = await createFloor(owner.token, owner.restaurantId);
    const table = await createTable(owner.token, owner.restaurantId, floor.id);
    const session = await openSession(owner.token, owner.restaurantId, table.id);

    const staleOpenedAt = new Date(Date.now() - (env.tableSessionAutoClose.maxHours + 1) * 60 * 60 * 1000);
    await TableSession.update({ openedAt: staleOpenedAt }, { where: { id: session.id } });

    await autoCloseStaleTableSessions();
    await expect(autoCloseStaleTableSessions()).resolves.not.toThrow();
  });
});
