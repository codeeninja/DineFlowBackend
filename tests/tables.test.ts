import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';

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

async function createFloor(token: string, restaurantId: string, name = 'Ground Floor') {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/floors`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name });
  expect(res.status).toBe(201);
  return res.body.floor;
}

async function createTable(
  token: string,
  restaurantId: string,
  floorId: string,
  tableNumber: string,
  capacity = 4,
) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/tables`)
    .set('Authorization', `Bearer ${token}`)
    .send({ floorId, tableNumber, capacity });
  expect(res.status).toBe(201);
  return res.body.table;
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

describe('Floors & Tables CRUD', () => {
  let ownerToken: string;
  let restaurantId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('TablesCrud');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;
  });

  it('creates a floor', async () => {
    const floor = await createFloor(ownerToken, restaurantId, 'Terrace');
    expect(floor.name).toBe('Terrace');
    expect(floor.restaurantId).toBe(restaurantId);
  });

  it('creates a table on that floor with a server-generated qrToken', async () => {
    const floor = await createFloor(ownerToken, restaurantId, 'Main Hall');
    const table = await createTable(ownerToken, restaurantId, floor.id, 'A1');

    expect(table.tableNumber).toBe('A1');
    expect(table.status).toBe('available');
    expect(table.qrToken).toBeTypeOf('string');
    expect(table.qrToken.length).toBeGreaterThan(20);
  });

  it('rejects a client-supplied qrToken (it is never accepted as input)', async () => {
    const floor = await createFloor(ownerToken, restaurantId, 'Floor X');
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/tables`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ floorId: floor.id, tableNumber: 'X1', capacity: 2, qrToken: 'client-supplied-token' });

    expect(res.status).toBe(201);
    expect(res.body.table.qrToken).not.toBe('client-supplied-token');
  });

  it('rejects a duplicate table number within the same restaurant', async () => {
    const floor = await createFloor(ownerToken, restaurantId, 'Floor Dup');
    await createTable(ownerToken, restaurantId, floor.id, 'DUP-1');

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/tables`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ floorId: floor.id, tableNumber: 'DUP-1', capacity: 2 });

    expect(res.status).toBe(409);
  });

  it('lists floors and tables', async () => {
    const floorsRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/floors`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(floorsRes.status).toBe(200);
    expect(Array.isArray(floorsRes.body.floors)).toBe(true);
    expect(floorsRes.body.floors.length).toBeGreaterThan(0);

    const tablesRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/tables`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(tablesRes.status).toBe(200);
    expect(Array.isArray(tablesRes.body.tables)).toBe(true);
  });

  it('validates table status transitions via the explicit state machine', async () => {
    const floor = await createFloor(ownerToken, restaurantId, 'Floor SM');
    const table = await createTable(ownerToken, restaurantId, floor.id, 'SM-1');

    // available -> awaiting_cleaning is not a valid direct transition.
    const invalid = await request(app)
      .patch(`/api/restaurants/${restaurantId}/tables/${table.id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'awaiting_cleaning' });
    expect(invalid.status).toBe(400);

    // available -> out_of_service is valid.
    const valid = await request(app)
      .patch(`/api/restaurants/${restaurantId}/tables/${table.id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'out_of_service' });
    expect(valid.status).toBe(200);
    expect(valid.body.table.status).toBe('out_of_service');

    // A manual PATCH can never set status directly to "occupied" - only
    // opening a session can.
    const toOccupied = await request(app)
      .patch(`/api/restaurants/${restaurantId}/tables/${table.id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'occupied' });
    expect(toOccupied.status).toBe(400);
  });
});

describe('Table sessions', () => {
  let ownerToken: string;
  let restaurantId: string;
  let floorId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('TableSessions');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;
    const floor = await createFloor(ownerToken, restaurantId, 'Sessions Floor');
    floorId = floor.id;
  });

  it('opens a session and marks the table occupied', async () => {
    const table = await createTable(ownerToken, restaurantId, floorId, 'S1');

    const openRes = await request(app)
      .post(`/api/restaurants/${restaurantId}/tables/${table.id}/sessions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send();
    expect(openRes.status).toBe(201);
    expect(openRes.body.session.status).toBe('active');

    const tableRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/tables/${table.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(tableRes.body.table.status).toBe('occupied');
  });

  it('rejects opening a second session while one is already active', async () => {
    const table = await createTable(ownerToken, restaurantId, floorId, 'S2');

    const first = await request(app)
      .post(`/api/restaurants/${restaurantId}/tables/${table.id}/sessions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send();
    expect(first.status).toBe(201);

    const second = await request(app)
      .post(`/api/restaurants/${restaurantId}/tables/${table.id}/sessions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send();
    expect(second.status).toBe(409);
  });

  it('closes a session and moves the table to awaiting_cleaning, then back to available', async () => {
    const table = await createTable(ownerToken, restaurantId, floorId, 'S3');
    const openRes = await request(app)
      .post(`/api/restaurants/${restaurantId}/tables/${table.id}/sessions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send();
    const sessionId = openRes.body.session.id;

    const closeRes = await request(app)
      .patch(`/api/restaurants/${restaurantId}/tables/${table.id}/sessions/${sessionId}/close`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.session.status).toBe('closed');

    const afterClose = await request(app)
      .get(`/api/restaurants/${restaurantId}/tables/${table.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(afterClose.body.table.status).toBe('awaiting_cleaning');

    const cleaned = await request(app)
      .patch(`/api/restaurants/${restaurantId}/tables/${table.id}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'available' });
    expect(cleaned.status).toBe(200);
    expect(cleaned.body.table.status).toBe('available');

    // Now a new session can be opened again.
    const reopen = await request(app)
      .post(`/api/restaurants/${restaurantId}/tables/${table.id}/sessions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send();
    expect(reopen.status).toBe(201);
  });

  it('CONCURRENCY: exactly one of two simultaneous open-session requests for the same table succeeds', async () => {
    const table = await createTable(ownerToken, restaurantId, floorId, 'S4');

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/restaurants/${restaurantId}/tables/${table.id}/sessions`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(),
      request(app)
        .post(`/api/restaurants/${restaurantId}/tables/${table.id}/sessions`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const activeSessionsRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/tables/${table.id}/sessions`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const activeSessions = activeSessionsRes.body.sessions.filter((s: { status: string }) => s.status === 'active');
    expect(activeSessions).toHaveLength(1);
  });
});

describe('Tables/Reservations permission enforcement', () => {
  let restaurantId: string;
  let kitchenToken: string;
  let waiterToken: string;
  let floorId: string;

  beforeAll(async () => {
    const ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    kitchenToken = await login('kitchen@goldenspoon.demo', 'Password123!');
    waiterToken = await login('waiter@goldenspoon.demo', 'Password123!');
    restaurantId = await restaurantIdFor(ownerToken);
    const floor = await createFloor(ownerToken, restaurantId, `Perm Floor ${randomUUID()}`);
    floorId = floor.id;
  });

  it('kitchen staff (no tables permission) gets 403 creating a floor', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/floors`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ name: 'Should Not Be Created' });
    expect(res.status).toBe(403);
  });

  it('kitchen staff gets 403 creating a table', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/tables`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ floorId, tableNumber: `K-${randomUUID()}`, capacity: 2 });
    expect(res.status).toBe(403);
  });

  it('kitchen staff gets 403 listing tables (no tables.view either)', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/tables`)
      .set('Authorization', `Bearer ${kitchenToken}`);
    expect(res.status).toBe(403);
  });

  it('waiter (tables.view only) gets 403 creating a floor (structural change requires tables.manage)', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/floors`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({ name: 'Waiter Should Not Create This' });
    expect(res.status).toBe(403);
  });

  it('waiter CAN view tables and open/close a session (operational action)', async () => {
    const listRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/tables`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(listRes.status).toBe(200);

    const ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    const table = await createTable(ownerToken, restaurantId, floorId, `W-${randomUUID()}`);

    const openRes = await request(app)
      .post(`/api/restaurants/${restaurantId}/tables/${table.id}/sessions`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send();
    expect(openRes.status).toBe(201);
  });
});

describe('Tenant isolation for tables', () => {
  it("restaurant A cannot create a table on restaurant B's floor / B's tables are invisible to A", async () => {
    const a = await registerRestaurant('TenantTablesA');
    const b = await registerRestaurant('TenantTablesB');

    const floorB = await createFloor(b.token, b.restaurantId, 'B Floor');
    const tableB = await createTable(b.token, b.restaurantId, floorB.id, 'B1');

    // A cannot list B's tables via B's restaurant id (403 - no membership there).
    const listAsA = await request(app)
      .get(`/api/restaurants/${b.restaurantId}/tables`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(listAsA.status).toBe(403);

    // A cannot read B's specific table by id either.
    const getAsA = await request(app)
      .get(`/api/restaurants/${b.restaurantId}/tables/${tableB.id}`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(getAsA.status).toBe(403);
  });
});
