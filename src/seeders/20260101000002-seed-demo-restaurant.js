'use strict';

const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');

// Realistic demo data: one restaurant tenant with an owner, manager, cashier,
// kitchen staff and waiter, plus a standalone platform super admin account.
// All demo accounts share the password below purely for local demo purposes.
const DEMO_PASSWORD = 'Password123!';

module.exports = {
  up: async (queryInterface) => {
    const now = new Date();
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

    const [roles] = await queryInterface.sequelize.query('SELECT id, name FROM roles');
    const roleIdByName = Object.fromEntries(roles.map((r) => [r.name, r.id]));

    // Every restaurant always belongs to an Organization (see
    // server/src/models/Organization.ts and the backfill in
    // server/src/migrations/20261216220001-create-organizations.js) - the demo
    // restaurant gets its own single-restaurant Organization here, same as any
    // restaurant created through authService.createRestaurantAndOwner would.
    const organizationId = uuidv4();
    await queryInterface.bulkInsert('organizations', [
      {
        id: organizationId,
        name: 'The Golden Spoon',
        code: 'TGS001',
        contact_email: null,
        contact_phone: null,
        country: 'India',
        is_active: true,
        created_at: now,
        updated_at: now,
      },
    ]);

    const restaurantId = uuidv4();
    await queryInterface.bulkInsert('restaurants', [
      {
        id: restaurantId,
        name: 'The Golden Spoon',
        slug: 'the-golden-spoon',
        email: 'hello@goldenspoon.demo',
        phone: '+1-555-0100',
        organization_id: organizationId,
        is_active: true,
        created_at: now,
        updated_at: now,
      },
    ]);

    await queryInterface.bulkInsert('restaurant_branches', [
      {
        id: uuidv4(),
        restaurant_id: restaurantId,
        name: 'Main Branch',
        address: '123 Market Street, Springfield',
        is_main: true,
        created_at: now,
        updated_at: now,
      },
    ]);

    const demoUsers = [
      { name: 'Olivia Owner', email: 'owner@goldenspoon.demo', role: 'owner' },
      { name: 'Mason Manager', email: 'manager@goldenspoon.demo', role: 'manager' },
      { name: 'Cara Cashier', email: 'cashier@goldenspoon.demo', role: 'cashier' },
      { name: 'Kyle Kitchen', email: 'kitchen@goldenspoon.demo', role: 'kitchen_staff' },
      { name: 'Wendy Waiter', email: 'waiter@goldenspoon.demo', role: 'waiter' },
    ];

    const userRows = demoUsers.map((u) => ({
      id: uuidv4(),
      name: u.name,
      email: u.email,
      password_hash: passwordHash,
      is_active: true,
      is_super_admin: false,
      created_at: now,
      updated_at: now,
    }));

    await queryInterface.bulkInsert('users', userRows);

    const restaurantUserRows = demoUsers.map((u, idx) => ({
      id: uuidv4(),
      restaurant_id: restaurantId,
      user_id: userRows[idx].id,
      role_id: roleIdByName[u.role],
      is_active: true,
      created_at: now,
      updated_at: now,
    }));

    await queryInterface.bulkInsert('restaurant_users', restaurantUserRows);

    // Platform-level super admin, not tied to any single restaurant.
    await queryInterface.bulkInsert('users', [
      {
        id: uuidv4(),
        name: 'Sam Super Admin',
        email: 'superadmin@dineflow.demo',
        password_hash: passwordHash,
        is_active: true,
        is_super_admin: true,
        created_at: now,
        updated_at: now,
      },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('restaurant_users', null, {});
    await queryInterface.bulkDelete('restaurant_branches', null, {});
    await queryInterface.bulkDelete('restaurants', null, {});
    await queryInterface.bulkDelete('organizations', { code: 'TGS001' }, {});
    await queryInterface.bulkDelete('users', null, {});
  },
};
