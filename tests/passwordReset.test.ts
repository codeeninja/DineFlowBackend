import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { User } from '../src/models';
import { hashOpaqueToken } from '../src/utils/tokens';

const app = createApp();

describe('Password reset flow', () => {
  const email = `reset-${randomUUID()}@example.com`;
  const originalPassword = 'Str0ngPassword!';

  beforeAll(async () => {
    const res = await request(app).post('/api/auth/register').send({
      restaurantName: 'Reset Test Restaurant',
      ownerName: 'Reset Owner',
      email,
      password: originalPassword,
    });
    expect(res.status).toBe(201);
  });

  it('forgot-password responds with a generic message whether or not the account exists', async () => {
    const known = await request(app).post('/api/auth/forgot-password').send({ email });
    const unknown = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: `nobody-${randomUUID()}@example.com` });

    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(known.body.message).toBe(unknown.body.message);
  });

  it('issues a token that can be used to reset the password, invalidating the old one', async () => {
    await request(app).post('/api/auth/forgot-password').send({ email });

    const user = await User.findOne({ where: { email } });
    expect(user!.passwordResetTokenHash).not.toBeNull();

    // We can't read the raw token from the (stubbed) email, so we simulate
    // "receiving the email" by minting a token ourselves and storing its hash
    // the same way the service does, proving the hash/expiry check works.
    const rawToken = 'test-simulated-raw-token';
    user!.passwordResetTokenHash = hashOpaqueToken(rawToken);
    user!.passwordResetExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await user!.save();

    const newPassword = 'NewStr0ngPassword!';
    const resetRes = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: rawToken, newPassword });
    expect(resetRes.status).toBe(200);

    const oldLogin = await request(app).post('/api/auth/login').send({ email, password: originalPassword });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app).post('/api/auth/login').send({ email, password: newPassword });
    expect(newLogin.status).toBe(200);
  });

  it('rejects an invalid/unknown reset token', async () => {
    const res = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: 'totally-made-up-token', newPassword: 'AnotherStr0ng1!' });
    expect(res.status).toBe(400);
  });
});
