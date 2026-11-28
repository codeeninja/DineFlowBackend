import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';

const app = createApp();

describe('POST /api/auth/login', () => {
  const email = `login-${randomUUID()}@example.com`;
  const password = 'Str0ngPassword!';

  beforeAll(async () => {
    const res = await request(app).post('/api/auth/register').send({
      restaurantName: 'Login Test Restaurant',
      ownerName: 'Login Owner',
      email,
      password,
    });
    expect(res.status).toBe(201);
  });

  it('succeeds with correct credentials and returns an access token', async () => {
    const res = await request(app).post('/api/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTypeOf('string');
    expect(res.body.user.email).toBe(email);
  });

  it('fails with an incorrect password', async () => {
    const res = await request(app).post('/api/auth/login').send({ email, password: 'WrongPassword1' });
    expect(res.status).toBe(401);
  });

  it('fails for an email that does not exist', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: `nobody-${randomUUID()}@example.com`, password });
    expect(res.status).toBe(401);
  });

  it('uses the same generic error message for wrong password vs unknown email (no user enumeration)', async () => {
    const wrongPassword = await request(app).post('/api/auth/login').send({ email, password: 'WrongPassword1' });
    const unknownEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: `nobody-${randomUUID()}@example.com`, password });

    expect(wrongPassword.body.error.message).toBe(unknownEmail.body.error.message);
  });

  it('supports refresh and logout revoking the refresh token', async () => {
    const loginRes = await request(app).post('/api/auth/login').send({ email, password });
    const cookie = loginRes.headers['set-cookie'][0];

    const refreshRes = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeTypeOf('string');

    const newCookie = refreshRes.headers['set-cookie'][0];

    const logoutRes = await request(app).post('/api/auth/logout').set('Cookie', newCookie);
    expect(logoutRes.status).toBe(204);

    // The now-revoked refresh token must no longer work.
    const refreshAfterLogout = await request(app).post('/api/auth/refresh').set('Cookie', newCookie);
    expect(refreshAfterLogout.status).toBe(401);
  });
});
