import { randomUUID } from 'crypto';
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';

// Mock the shared Groq call at its lowest seam (`callGroqChatCompletion`) so
// these tests never hit the real network - every feature built on top of it
// (menu description drafting, upsell suggestion, voice-order parsing) is
// exercised against a planted, known response instead. `parseJsonResponse`
// is left as the real implementation since it's a pure helper worth testing
// for real.
vi.mock('../src/services/aiService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/aiService')>();
  return {
    ...actual,
    callGroqChatCompletion: vi.fn(),
  };
});

import { createApp } from '../src/app';
import { callGroqChatCompletion } from '../src/services/aiService';

const app = createApp();
const mockedCallGroq = vi.mocked(callGroqChatCompletion);

// Isolate each test's assertions about call count/args - without this, calls
// from an earlier test in this file would still show up in a later test's
// `toHaveBeenCalled()`/`toHaveBeenCalledTimes()` checks.
beforeEach(() => {
  mockedCallGroq.mockReset();
});

async function login(email: string, password: string) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

async function registerRestaurant(label: string) {
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      restaurantName: `${label} ${randomUUID()}`,
      ownerName: `${label} Owner`,
      email: `${label}-${randomUUID()}@example.com`,
      password: 'Str0ngPassword!',
    });
  expect(res.status).toBe(201);
  const token = res.body.accessToken as string;
  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  return {
    token,
    restaurantId: me.body.memberships[0].restaurant.id as string,
    slug: me.body.memberships[0].restaurant.slug as string,
  };
}

describe('AI: menu description generation (menu.manage)', () => {
  let ownerToken: string;
  let restaurantId: string;

  beforeAll(async () => {
    const restaurant = await registerRestaurant('AiDescPlace');
    ownerToken = restaurant.token;
    restaurantId = restaurant.restaurantId;
  });

  it('returns the AI-drafted description as a plain string, without saving anything', async () => {
    // `callGroqChatCompletion` is mocked directly here (see top of file), so
    // it already returns the post-<think>-stripped text its real
    // implementation would hand back - that stripping itself is covered for
    // real, unmocked, in tests/aiService.test.ts.
    mockedCallGroq.mockResolvedValueOnce('A classic wood-fired margherita with fresh mozzarella and basil.');

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/menu-items/generate-description`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Margherita Pizza', category: 'Pizza', notes: 'fresh mozzarella, basil, san marzano tomatoes' });

    expect(res.status).toBe(200);
    expect(typeof res.body.description).toBe('string');
    expect(res.body.description).toBe('A classic wood-fired margherita with fresh mozzarella and basil.');
  });

  it('degrades to a null description (never a 500) when the AI call fails entirely', async () => {
    mockedCallGroq.mockResolvedValueOnce(null);

    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/menu-items/generate-description`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Mystery Dish' });

    expect(res.status).toBe(200);
    expect(res.body.description).toBeNull();
  });

  it('rejects an unauthenticated request', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/menu-items/generate-description`)
      .send({ name: 'Margherita Pizza' });
    expect(res.status).toBe(401);
  });

  it('rejects a staff member who lacks menu.manage (e.g. kitchen_staff) with 403', async () => {
    // kitchen_staff only exists in the demo seed restaurant, not this fresh
    // one - use the seeded demo restaurant + its kitchen_staff account
    // instead, matching the pattern in menu.permissions.test.ts.
    const demoOwnerToken = await login('owner@goldenspoon.demo', 'Password123!');
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${demoOwnerToken}`);
    const demoRestaurantId = me.body.memberships[0].restaurant.id as string;

    const kitchenToken = await login('kitchen@goldenspoon.demo', 'Password123!');

    const res = await request(app)
      .post(`/api/restaurants/${demoRestaurantId}/menu-items/generate-description`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ name: 'Margherita Pizza' });

    expect(res.status).toBe(403);
    expect(mockedCallGroq).not.toHaveBeenCalled();
  });

  it('validates the request body (name is required)', async () => {
    const res = await request(app)
      .post(`/api/restaurants/${restaurantId}/menu-items/generate-description`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ category: 'Pizza' });
    expect(res.status).toBe(400);
  });
});

describe('AI: public upsell addon suggestion', () => {
  let restaurant: { token: string; restaurantId: string; slug: string };
  let pizzaName: string;
  let cokeName: string;
  let saladName: string;

  beforeAll(async () => {
    restaurant = await registerRestaurant('AiUpsellPlace');

    const category = await request(app)
      .post(`/api/restaurants/${restaurant.restaurantId}/categories`)
      .set('Authorization', `Bearer ${restaurant.token}`)
      .send({ name: `Mains ${randomUUID()}` });
    const categoryId = category.body.category.id;

    pizzaName = `Margherita Pizza ${randomUUID()}`;
    cokeName = `Coke ${randomUUID()}`;
    saladName = `Caesar Salad ${randomUUID()}`;

    for (const name of [pizzaName, cokeName, saladName]) {
      await request(app)
        .post(`/api/restaurants/${restaurant.restaurantId}/menu-items`)
        .set('Authorization', `Bearer ${restaurant.token}`)
        .send({ categoryId, name, basePrice: 10, isAvailable: true });
    }
  });

  it('TAMPER TEST: rejects a hallucinated/non-existent item name from the AI rather than inventing it', async () => {
    mockedCallGroq.mockResolvedValueOnce(
      JSON.stringify({ itemName: 'Unicorn Tacos Supreme (does not exist)', reason: 'Fabricated by the model' }),
    );

    const res = await request(app).post(`/api/public/restaurants/${restaurant.slug}/menu/suggest-addon`).send({
      cartItems: [{ name: pizzaName, category: 'Mains' }],
    });

    expect(res.status).toBe(200);
    expect(res.body.item).toBeNull();
    expect(res.body.reason).toBeNull();
  });

  it('accepts and returns a real menu item the AI suggested, with its real id/price', async () => {
    mockedCallGroq.mockResolvedValueOnce(JSON.stringify({ itemName: cokeName, reason: 'Great with pizza' }));

    const res = await request(app).post(`/api/public/restaurants/${restaurant.slug}/menu/suggest-addon`).send({
      cartItems: [{ name: pizzaName, category: 'Mains' }],
    });

    expect(res.status).toBe(200);
    expect(res.body.item.name).toBe(cokeName);
    expect(typeof res.body.item.id).toBe('string');
    expect(res.body.item.basePrice).toBe(10);
    expect(res.body.reason).toBe('Great with pizza');
  });

  it('degrades to no suggestion (never a 500) when the AI call fails entirely', async () => {
    mockedCallGroq.mockResolvedValueOnce(null);

    const res = await request(app).post(`/api/public/restaurants/${restaurant.slug}/menu/suggest-addon`).send({
      cartItems: [{ name: pizzaName }],
    });

    expect(res.status).toBe(200);
    expect(res.body.item).toBeNull();
  });

  it('degrades to no suggestion on malformed (non-JSON) AI output', async () => {
    mockedCallGroq.mockResolvedValueOnce('sure! here is a great pairing for you: garlic bread');

    const res = await request(app).post(`/api/public/restaurants/${restaurant.slug}/menu/suggest-addon`).send({
      cartItems: [{ name: pizzaName }],
    });

    expect(res.status).toBe(200);
    expect(res.body.item).toBeNull();
  });

  it('never suggests an item already in the cart', async () => {
    // Even if the AI (incorrectly) suggests the item already in the cart,
    // candidates sent to the prompt exclude cart items - but assert the
    // defensive behavior holds if it still echoes it back.
    mockedCallGroq.mockResolvedValueOnce(JSON.stringify({ itemName: pizzaName, reason: 'More pizza!' }));

    const res = await request(app).post(`/api/public/restaurants/${restaurant.slug}/menu/suggest-addon`).send({
      cartItems: [{ name: pizzaName }],
    });

    expect(res.status).toBe(200);
    expect(res.body.item).toBeNull();
  });

  it('404s for an unknown restaurant', async () => {
    const res = await request(app)
      .post(`/api/public/restaurants/no-such-restaurant-${randomUUID()}/menu/suggest-addon`)
      .send({ cartItems: [{ name: 'Anything' }] });
    expect(res.status).toBe(404);
  });

  it('validates the request body (cartItems must be a non-empty array)', async () => {
    const res = await request(app)
      .post(`/api/public/restaurants/${restaurant.slug}/menu/suggest-addon`)
      .send({ cartItems: [] });
    expect(res.status).toBe(400);
  });

  // Keep references alive for lint/TS (used above); satisfies "declared but
  // read" without an extra describe-level no-op.
  it('fixture sanity: all three seeded items are distinct', () => {
    expect(new Set([pizzaName, cokeName, saladName]).size).toBe(3);
  });
});

describe('AI: public voice-order parsing', () => {
  let restaurant: { token: string; restaurantId: string; slug: string };
  let pizzaName: string;
  let cokeName: string;

  beforeAll(async () => {
    restaurant = await registerRestaurant('AiVoicePlace');

    const category = await request(app)
      .post(`/api/restaurants/${restaurant.restaurantId}/categories`)
      .set('Authorization', `Bearer ${restaurant.token}`)
      .send({ name: `Mains ${randomUUID()}` });
    const categoryId = category.body.category.id;

    pizzaName = `Margherita Pizza ${randomUUID()}`;
    cokeName = `Coke ${randomUUID()}`;

    for (const name of [pizzaName, cokeName]) {
      await request(app)
        .post(`/api/restaurants/${restaurant.restaurantId}/menu-items`)
        .set('Authorization', `Bearer ${restaurant.token}`)
        .send({ categoryId, name, basePrice: 10, isAvailable: true });
    }
  });

  it('matches real items with quantities and reports unmatched phrases separately', async () => {
    mockedCallGroq.mockResolvedValueOnce(
      JSON.stringify({
        items: [
          { name: pizzaName, quantity: 2 },
          { name: cokeName, quantity: 1 },
        ],
        unmatched: ['a side of mystery fries'],
      }),
    );

    const res = await request(app)
      .post(`/api/public/restaurants/${restaurant.slug}/menu/parse-voice-order`)
      .send({ transcript: `two ${pizzaName} and a ${cokeName}, also some mystery fries` });

    expect(res.status).toBe(200);
    expect(res.body.matched).toHaveLength(2);
    expect(res.body.matched[0]).toMatchObject({ name: pizzaName, quantity: 2, basePrice: 10 });
    expect(typeof res.body.matched[0].menuItemId).toBe('string');
    expect(res.body.matched[1]).toMatchObject({ name: cokeName, quantity: 1 });
    expect(res.body.unmatched).toEqual(['a side of mystery fries']);
  });

  it('TAMPER TEST: drops an item name the AI invented instead of matching it to a real item', async () => {
    mockedCallGroq.mockResolvedValueOnce(
      JSON.stringify({
        items: [{ name: 'Invented Burger Deluxe (not on menu)', quantity: 1 }],
        unmatched: [],
      }),
    );

    const res = await request(app)
      .post(`/api/public/restaurants/${restaurant.slug}/menu/parse-voice-order`)
      .send({ transcript: 'one invented burger deluxe please' });

    expect(res.status).toBe(200);
    expect(res.body.matched).toEqual([]);
    expect(res.body.unmatched).toEqual(['Invented Burger Deluxe (not on menu)']);
  });

  it('degrades to a fully-unmatched result (never a 500) when the AI call fails entirely', async () => {
    mockedCallGroq.mockResolvedValueOnce(null);

    const res = await request(app)
      .post(`/api/public/restaurants/${restaurant.slug}/menu/parse-voice-order`)
      .send({ transcript: `two ${pizzaName}` });

    expect(res.status).toBe(200);
    expect(res.body.matched).toEqual([]);
    expect(res.body.unmatched).toEqual([`two ${pizzaName}`]);
  });

  it('rejects an empty transcript with 400', async () => {
    const res = await request(app)
      .post(`/api/public/restaurants/${restaurant.slug}/menu/parse-voice-order`)
      .send({ transcript: '   ' });
    expect(res.status).toBe(400);
  });
});
