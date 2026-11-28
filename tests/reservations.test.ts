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

async function createFloor(token: string, restaurantId: string, name: string) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/floors`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name });
  expect(res.status).toBe(201);
  return res.body.floor;
}

async function createTable(token: string, restaurantId: string, floorId: string, tableNumber: string) {
  const res = await request(app)
    .post(`/api/restaurants/${restaurantId}/tables`)
    .set('Authorization', `Bearer ${token}`)
    .send({ floorId, tableNumber, capacity: 4 });
  expect(res.status).toBe(201);
  return res.body.table;
}

function reservationPayload(tableId: string, overrides: Record<string, unknown> = {}) {
  return {
    tableId,
    customerName: 'Jane Diner',
    customerPhone: '+1-555-0101',
    partySize: 2,
    reservationTime: '2026-12-05T18:00:00.000Z',
    durationMinutes: 90,
    ...overrides,
  };
}

describe('Reservations CRUD + conflict rejection', () => {
  let ownerToken: string;
  let restaurantId: string;
  let tableId: string;

  beforeAll(async () => {
    const owner = await registerRestaurant('ReservationsCrud');
    ownerToken = owner.token;
    restaurantId = owner.restaurantId;
    const floor = await createFloor(ownerToken, restaurantId, 'Main');
    const table = await createTable(ownerToken, restaurantId, floor.id, 'R1');
    tableId = table.id;
  });

  it('creates a reservation', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/reservations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(reservationPayload(tableId));
    expect(res.status).toBe(201);
    expect(res.body.reservation.status).toBe('pending');
    expect(res.body.reservation.tableId).toBe(tableId);
  });

  it('rejects an overlapping reservation on the same table', async () => {
    const conflicting = await request(app)
      .post(`/api/restaurants/${restaurantId}/reservations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(reservationPayload(tableId, { reservationTime: '2026-12-05T18:30:00.000Z', customerName: 'Overlap Guy' }));
    expect(conflicting.status).toBe(409);
  });

  it('allows a non-overlapping reservation on the same table right after the first one ends', async () => {
    // First reservation is 18:00-19:30. A reservation starting exactly at
    // 19:30 does not overlap.
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/reservations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(reservationPayload(tableId, { reservationTime: '2026-12-05T19:30:00.000Z', customerName: 'Next Slot' }));
    expect(res.status).toBe(201);
  });

  it('allows an overlapping-time reservation on a DIFFERENT table', async () => {
    const floor = await createFloor(ownerToken, restaurantId, 'Second Floor');
    const otherTable = await createTable(ownerToken, restaurantId, floor.id, 'R2');

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/reservations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(reservationPayload(otherTable.id, { customerName: 'Different Table' }));
    expect(res.status).toBe(201);
  });

  it('a cancelled reservation no longer blocks that slot', async () => {
    const floor = await createFloor(ownerToken, restaurantId, 'Cancel Floor');
    const table = await createTable(ownerToken, restaurantId, floor.id, 'R3');

    const first = await request(app)
      .post(`/api/restaurants/${restaurantId}/reservations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(reservationPayload(table.id, { reservationTime: '2026-12-06T12:00:00.000Z' }));
    expect(first.status).toBe(201);

    const cancel = await request(app)
      .post(`/api/restaurants/${restaurantId}/reservations/${first.body.reservation.id}/cancel`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(cancel.status).toBe(200);
    expect(cancel.body.reservation.status).toBe('cancelled');

    const second = await request(app)
      .post(`/api/restaurants/${restaurantId}/reservations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(reservationPayload(table.id, { reservationTime: '2026-12-06T12:00:00.000Z', customerName: 'After Cancel' }));
    expect(second.status).toBe(201);
  });

  it('CONCURRENCY: exactly one of two simultaneous overlapping booking attempts for the same table succeeds', async () => {
    const floor = await createFloor(ownerToken, restaurantId, 'Concurrency Floor');
    const table = await createTable(ownerToken, restaurantId, floor.id, 'R-CONC');

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/restaurants/${restaurantId}/reservations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(reservationPayload(table.id, { reservationTime: '2026-12-07T20:00:00.000Z', customerName: 'Racer One' })),
      request(app)
        .post(`/api/restaurants/${restaurantId}/reservations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(reservationPayload(table.id, { reservationTime: '2026-12-07T20:15:00.000Z', customerName: 'Racer Two' })),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const listRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/reservations?date=2026-12-07`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const nonCancelled = listRes.body.reservations.filter((r: { status: string }) => r.status !== 'cancelled');
    expect(nonCancelled).toHaveLength(1);
  });
});

describe('Seating a reservation', () => {
  let ownerToken: string;
  let waiterToken: string;
  let restaurantId: string;

  beforeAll(async () => {
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    waiterToken = await login('waiter@goldenspoon.demo', 'Password123!');
    restaurantId = await restaurantIdFor(ownerToken);
  });

  it('waiter (reservations.view) can seat a reservation, which opens a session and flips the table to occupied', async () => {
    const floor = await createFloor(ownerToken, restaurantId, `Seat Floor ${randomUUID()}`);
    const table = await createTable(ownerToken, restaurantId, floor.id, `SEAT-${randomUUID()}`);

    const createRes = await request(app)
      .post(`/api/restaurants/${restaurantId}/reservations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(reservationPayload(table.id, { reservationTime: '2026-12-08T13:00:00.000Z', customerName: 'Seat Me' }));
    expect(createRes.status).toBe(201);
    const reservationId = createRes.body.reservation.id;

    const seatRes = await request(app)
      .post(`/api/restaurants/${restaurantId}/reservations/${reservationId}/seat`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({});
    expect(seatRes.status).toBe(200);
    expect(seatRes.body.reservation.status).toBe('seated');
    expect(seatRes.body.session.status).toBe('active');

    const tableRes = await request(app)
      .get(`/api/restaurants/${restaurantId}/tables/${table.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(tableRes.body.table.status).toBe('occupied');
  });
});

describe('Reservations permission enforcement', () => {
  let restaurantId: string;
  let kitchenToken: string;
  let waiterToken: string;

  beforeAll(async () => {
    const ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    kitchenToken = await login('kitchen@goldenspoon.demo', 'Password123!');
    waiterToken = await login('waiter@goldenspoon.demo', 'Password123!');
    restaurantId = await restaurantIdFor(ownerToken);
  });

  it('kitchen staff gets 403 listing reservations', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/reservations`)
      .set('Authorization', `Bearer ${kitchenToken}`);
    expect(res.status).toBe(403);
  });

  it('kitchen staff gets 403 creating a reservation', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/reservations`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send(reservationPayload(randomUUID()));
    expect(res.status).toBe(403);
  });

  it('waiter (reservations.view only) gets 403 creating a reservation (requires reservations.manage)', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/reservations`)
      .set('Authorization', `Bearer ${waiterToken}`)
      .send(reservationPayload(randomUUID()));
    expect(res.status).toBe(403);
  });

  it('waiter CAN list reservations', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/reservations`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(res.status).toBe(200);
  });
});

describe('Tenant isolation for reservations', () => {
  it("restaurant A cannot list or create reservations against restaurant B", async () => {
    const a = await registerRestaurant('TenantResA');
    const b = await registerRestaurant('TenantResB');
    const floorB = await createFloor(b.token, b.restaurantId, 'B Floor');
    const tableB = await createTable(b.token, b.restaurantId, floorB.id, 'B1');

    const listAsA = await request(app)
      .get(`/api/restaurants/${b.restaurantId}/reservations`)
      .set('Authorization', `Bearer ${a.token}`);
    expect(listAsA.status).toBe(403);

    const createAsA = await request(app)
      .post(`/api/restaurants/${b.restaurantId}/reservations`)
      .set('Authorization', `Bearer ${a.token}`)
      .send(reservationPayload(tableB.id));
    expect(createAsA.status).toBe(403);
  });
});
