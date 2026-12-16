'use strict';

const { v4: uuidv4 } = require('uuid');

// Derives a short, unique-ish organization code from a restaurant's existing
// (already-unique) slug, e.g. "the-golden-spoon" -> "THEGOLDENS". Collisions
// are resolved below with a numeric suffix - this only needs to be "good
// enough" for a one-time backfill; going forward, new organizations get a
// nicer initials-based code (see server/src/services/organizationService.ts).
function codeFromSlug(slug, name) {
  const alnum = (slug || name || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return (alnum || 'ORG').slice(0, 12);
}

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('organizations', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      name: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      code: {
        type: Sequelize.STRING(20),
        allowNull: false,
        unique: true,
      },
      contact_email: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      contact_phone: {
        type: Sequelize.STRING(30),
        allowNull: true,
      },
      country: {
        type: Sequelize.STRING(100),
        allowNull: true,
        defaultValue: 'India',
      },
      is_active: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('now'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('now'),
      },
    });

    // Additive, nullable FK - deliberately NOT required, so no existing
    // restaurant row is ever left in a broken state by this migration alone.
    // The backfill below immediately fills it in for every restaurant that
    // predates this column; going forward it is always set at creation time
    // (see server/src/services/authService.ts's createRestaurantAndOwner,
    // shared by both the public self-signup flow and super-admin
    // provisioning).
    await queryInterface.addColumn('restaurants', 'organization_id', {
      type: Sequelize.UUID,
      allowNull: true,
      references: { model: 'organizations', key: 'id' },
      onDelete: 'SET NULL',
      onUpdate: 'CASCADE',
    });
    await queryInterface.addIndex('restaurants', ['organization_id']);

    // Backfill: every restaurant that already exists (demo data, anything
    // created before this migration) gets its own brand-new, single-restaurant
    // Organization named after itself, so `organization_id` is never left
    // null for a pre-existing restaurant. New restaurants never hit this path
    // - they get their Organization created directly by
    // authService.createRestaurantAndOwner (or attached to an existing one
    // via the platform provisioning flow's optional `organizationId`) at
    // creation time instead.
    const [restaurants] = await queryInterface.sequelize.query(
      'SELECT id, name, slug FROM restaurants WHERE organization_id IS NULL',
    );

    if (restaurants.length > 0) {
      const now = new Date();
      const usedCodes = new Set();

      const organizationRows = [];
      const restaurantIdToOrganizationId = new Map();

      for (const restaurant of restaurants) {
        const base = codeFromSlug(restaurant.slug, restaurant.name);
        let candidate = base;
        let suffix = 1;
        while (usedCodes.has(candidate)) {
          candidate = `${base}-${suffix}`;
          suffix += 1;
        }
        usedCodes.add(candidate);

        const organizationId = uuidv4();
        restaurantIdToOrganizationId.set(restaurant.id, organizationId);
        organizationRows.push({
          id: organizationId,
          name: restaurant.name,
          code: candidate,
          contact_email: null,
          contact_phone: null,
          country: 'India',
          is_active: true,
          created_at: now,
          updated_at: now,
        });
      }

      // Insert every backfilled Organization first, then point each
      // restaurant at its new row - never the other way around, since
      // `restaurants.organization_id` carries a real FK constraint.
      await queryInterface.bulkInsert('organizations', organizationRows);

      for (const [restaurantId, organizationId] of restaurantIdToOrganizationId.entries()) {
        await queryInterface.sequelize.query(
          'UPDATE restaurants SET organization_id = :organizationId WHERE id = :restaurantId',
          { replacements: { organizationId, restaurantId } },
        );
      }
    }
  },

  down: async (queryInterface) => {
    await queryInterface.removeIndex('restaurants', ['organization_id']);
    await queryInterface.removeColumn('restaurants', 'organization_id');
    await queryInterface.dropTable('organizations');
  },
};
