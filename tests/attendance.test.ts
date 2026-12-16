import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { AttendanceRecord } from '../src/models';

const app = createApp();

function uniqueEmail(prefix: string) {
  return `${prefix}+${randomUUID()}@example.com`;
}

async function login(email: string, password: string) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

describe('Staff Attendance (clock-in/clock-out + daily roster)', () => {
  let ownerToken: string;
  let managerToken: string;
  let waiterToken: string;
  let restaurantId: string;
  let waiterUserId: string;
  let today: string;

  beforeAll(async () => {
    ownerToken = await login('owner@goldenspoon.demo', 'Password123!');
    managerToken = await login('manager@goldenspoon.demo', 'Password123!');

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ownerToken}`);
    restaurantId = me.body.memberships[0].restaurant.id as string;

    const waiterEmail = uniqueEmail('attendance-waiter');
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Attendance Waiter', email: waiterEmail, password: 'Str0ngPassword!', roleName: 'waiter' });
    expect(create.status).toBe(201);
    waiterUserId = create.body.staff.user.id as string;
    waiterToken = await login(waiterEmail, 'Str0ngPassword!');

    today = new Date().toISOString().slice(0, 10);
  });

  it('daily roster includes a staff member who has not clocked in yet, with null attendance', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/attendance`)
      .query({ date: today })
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.roster.date).toBe(today);
    const row = res.body.roster.staff.find((s: { user: { id: string } }) => s.user.id === waiterUserId);
    expect(row).toBeDefined();
    expect(row.status).toBe('not_clocked_in');
    expect(row.attendance).toBeNull();
  });

  it('a non-owner/manager (waiter) cannot access the roster (403 - lacks staff.view)', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/attendance`)
      .set('Authorization', `Bearer ${waiterToken}`);
    expect(res.status).toBe(403);
  });

  it('clock-in creates a record for today', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/attendance/clock-in`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ userId: waiterUserId });

    expect(res.status).toBe(200);
    expect(res.body.attendance.clockInAt).toBeTruthy();
    expect(res.body.attendance.clockOutAt).toBeNull();
    expect(res.body.attendance.status).toBe('clocked_in');
    expect(res.body.attendance.method).toBe('self');
    expect(res.body.attendance.date).toBe(today);

    const dbRecord = await AttendanceRecord.findOne({ where: { restaurantId, userId: waiterUserId, date: today } });
    expect(dbRecord).not.toBeNull();
  });

  it('the roster now reflects the clocked-in status for that staff member', async () => {
    const res = await request(app)
      .get(`/api/restaurants/${restaurantId}/attendance`)
      .query({ date: today })
      .set('Authorization', `Bearer ${managerToken}`);

    expect(res.status).toBe(200);
    const row = res.body.roster.staff.find((s: { user: { id: string } }) => s.user.id === waiterUserId);
    expect(row.status).toBe('clocked_in');
    expect(row.attendance.clockInAt).toBeTruthy();
  });

  it('a second clock-in without a clock-out is rejected with 409', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/attendance/clock-in`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ userId: waiterUserId });
    expect(res.status).toBe(409);
  });

  it('clock-out without having clocked in first is rejected with 400 (fresh staff member)', async () => {
    const freshEmail = uniqueEmail('never-clocked-in');
    const create = await request(app)
      .post(`/api/restaurants/${restaurantId}/staff`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Never Clocked In', email: freshEmail, password: 'Str0ngPassword!', roleName: 'cashier' });
    expect(create.status).toBe(201);
    const freshUserId = create.body.staff.user.id as string;

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/attendance/clock-out`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ userId: freshUserId });
    expect(res.status).toBe(400);
  });

  it('clock-out computes hours worked correctly', async () => {
    const dbRecord = await AttendanceRecord.findOne({ where: { restaurantId, userId: waiterUserId, date: today } });
    expect(dbRecord).not.toBeNull();
    // Backdate the clock-in by exactly 2 hours so the computed duration is exact.
    dbRecord!.clockInAt = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await dbRecord!.save();

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/attendance/clock-out`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ userId: waiterUserId });

    expect(res.status).toBe(200);
    expect(res.body.attendance.clockOutAt).toBeTruthy();
    expect(res.body.attendance.status).toBe('clocked_out');
    expect(res.body.attendance.hoursWorked).toBeCloseTo(2, 1);
  });

  it('clocking out again (already clocked out) is rejected with 400', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/attendance/clock-out`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ userId: waiterUserId });
    expect(res.status).toBe(400);
  });

  describe('manager override (POST .../attendance/mark)', () => {
    let markTargetUserId: string;
    const markDate = '2026-01-15';

    beforeAll(async () => {
      const email = uniqueEmail('mark-target');
      const create = await request(app)
        .post(`/api/restaurants/${restaurantId}/staff`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Mark Target', email, password: 'Str0ngPassword!', roleName: 'kitchen_staff' });
      expect(create.status).toBe(201);
      markTargetUserId = create.body.staff.user.id as string;
    });

    it('a non-owner/manager (waiter) gets 403 trying to mark attendance (lacks staff.manage)', async () => {
      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/attendance/mark`)
        .set('Authorization', `Bearer ${waiterToken}`)
        .send({ userId: markTargetUserId, date: markDate, clockInAt: `${markDate}T09:00:00.000Z` });
      expect(res.status).toBe(403);
    });

    it('a manager (lacks staff.manage, only staff.view) also gets 403', async () => {
      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/attendance/mark`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ userId: markTargetUserId, date: markDate, clockInAt: `${markDate}T09:00:00.000Z` });
      expect(res.status).toBe(403);
    });

    it('owner can override/backfill a historical attendance record, and it records who did it', async () => {
      const ownerMe = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ownerToken}`);
      const ownerId = ownerMe.body.user.id as string;

      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/attendance/mark`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          userId: markTargetUserId,
          date: markDate,
          clockInAt: `${markDate}T09:00:00.000Z`,
          clockOutAt: `${markDate}T17:30:00.000Z`,
        });

      expect(res.status).toBe(200);
      expect(res.body.attendance.method).toBe('manager_override');
      expect(res.body.attendance.markedByUserId).toBe(ownerId);
      expect(res.body.attendance.hoursWorked).toBeCloseTo(8.5, 2);

      const dbRecord = await AttendanceRecord.findOne({
        where: { restaurantId, userId: markTargetUserId, date: markDate },
      });
      expect(dbRecord).not.toBeNull();
      expect(dbRecord!.method).toBe('manager_override');
      expect(dbRecord!.markedByUserId).toBe(ownerId);
    });

    it('the unique-per-day constraint holds: the roster for that historical date shows exactly one record', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/attendance`)
        .query({ date: markDate })
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      const matches = res.body.roster.staff.filter(
        (s: { user: { id: string } }) => s.user.id === markTargetUserId,
      );
      expect(matches).toHaveLength(1);
      expect(matches[0].attendance.clockInAt).toBeTruthy();
      expect(matches[0].attendance.clockOutAt).toBeTruthy();
    });
  });

  describe('CSV export (GET .../attendance/export)', () => {
    it('returns a real, parseable CSV with the rows in the requested date range', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/attendance/export`)
        .query({ from: '2026-01-01', to: '2026-01-31' })
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.headers['content-disposition']).toMatch(/attachment; filename="attendance-.*\.csv"/);

      const lines = res.text.trim().split('\r\n');
      expect(lines[0]).toBe('Staff Name,Date,Clock In,Clock Out,Hours,Method');
      // At least the manager-override row created above for 2026-01-15 is in range.
      expect(lines.some((l) => l.includes('2026-01-15') && l.includes('manager_override'))).toBe(true);
    });

    it('excludes rows outside the requested range', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/attendance/export`)
        .query({ from: '2025-01-01', to: '2025-01-31' })
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      const lines = res.text.trim().split('\r\n');
      expect(lines).toHaveLength(1); // header only
    });

    it('a non-owner/manager (waiter) gets 403 trying to export (lacks staff.manage)', async () => {
      const res = await request(app)
        .get(`/api/restaurants/${restaurantId}/attendance/export`)
        .query({ from: '2026-01-01', to: '2026-01-31' })
        .set('Authorization', `Bearer ${waiterToken}`);
      expect(res.status).toBe(403);
    });
  });

  describe('Attendance tenant isolation', () => {
    it("restaurant A's owner cannot clock in a restaurant B staff member", async () => {
      const aEmail = uniqueEmail('attendance-tenant-a');
      const aRegister = await request(app).post('/api/auth/register').send({
        restaurantName: 'Attendance Tenant A',
        ownerName: 'A Owner',
        email: aEmail,
        password: 'Str0ngPassword!',
      });
      expect(aRegister.status).toBe(201);
      const aToken = aRegister.body.accessToken as string;

      const res = await request(app)
        .post(`/api/restaurants/${restaurantId}/attendance/clock-in`)
        .set('Authorization', `Bearer ${aToken}`)
        .send({ userId: waiterUserId });

      expect(res.status).toBe(403);
    });
  });
});
