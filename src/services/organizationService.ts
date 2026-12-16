import { Transaction } from 'sequelize';
import { Organization, Restaurant } from '../models';
import { ApiError } from '../utils/ApiError';
import type { CreateOrganizationInput, UpdateOrganizationInput } from '../validation/platformSchemas';

function codeFromName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = words
    .map((word) => word[0])
    .join('')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return initials.slice(0, 6) || 'ORG';
}

/**
 * Generates a short, unique, human-readable Organization code (e.g.
 * "TGS001") from a seed name, numbering sequentially until a free one is
 * found. Only used for auto-created, single-restaurant organizations (see
 * `autoCreateOrganizationForRestaurant` below) - an explicit
 * `POST /api/platform/organizations` call supplies its own code instead (see
 * `createOrganization`), checked for uniqueness there.
 */
async function generateUniqueCode(seed: string, transaction?: Transaction): Promise<string> {
  const base = codeFromName(seed);
  let attempt = 1;
  // Practically this loop runs 0-1 times; bounded to avoid any infinite loop,
  // same discipline as authService.generateUniqueSlug.
  while (attempt < 1000) {
    const candidate = `${base}${String(attempt).padStart(3, '0')}`;
    const existing = await Organization.findOne({ where: { code: candidate }, transaction });
    if (!existing) return candidate;
    attempt += 1;
  }
  throw ApiError.internal('Could not generate a unique organization code');
}

/**
 * Auto-creates a new single-restaurant Organization, inside the caller's own
 * transaction, for a restaurant that isn't being attached to an existing one.
 * Called from `authService.createRestaurantAndOwner` - both the public
 * self-signup flow and the platform provisioning flow (when `organizationId`
 * is omitted) go through that one function, so "every restaurant always has
 * an organization" holds for every creation path, not just the super-admin
 * one. See server/src/services/authService.ts.
 */
export async function autoCreateOrganizationForRestaurant(
  name: string,
  transaction: Transaction,
): Promise<Organization> {
  const code = await generateUniqueCode(name, transaction);
  return Organization.create({ name, code, isActive: true }, { transaction });
}

function toOrganizationSummary(org: Organization, restaurants: Restaurant[]) {
  return {
    id: org.id,
    name: org.name,
    code: org.code,
    contactEmail: org.contactEmail,
    contactPhone: org.contactPhone,
    country: org.country,
    isActive: org.isActive,
    createdAt: org.createdAt,
    restaurantCount: restaurants.length,
    activeRestaurantCount: restaurants.filter((r) => r.isActive).length,
  };
}

/** Lists every Organization with its restaurant counts, for the Platform
 * admin "Organizations" list view. */
export async function listOrganizations() {
  const organizations = await Organization.findAll({
    order: [['createdAt', 'ASC']],
    include: [{ model: Restaurant, as: 'restaurants' }],
  });

  return organizations.map((org) => toOrganizationSummary(org, (org.get('restaurants') as Restaurant[]) ?? []));
}

/** Organization detail, including the list of restaurants under it - for the
 * Platform admin's click-through "this organization's restaurants" view. */
export async function getOrganizationById(id: string) {
  const org = await Organization.findByPk(id, {
    include: [{ model: Restaurant, as: 'restaurants' }],
  });
  if (!org) {
    throw ApiError.notFound('Organization not found');
  }

  const restaurants = (org.get('restaurants') as Restaurant[]) ?? [];

  return {
    ...toOrganizationSummary(org, restaurants),
    restaurants: restaurants.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      isActive: r.isActive,
      createdAt: r.createdAt,
    })),
  };
}

/**
 * Explicit super-admin-triggered Organization creation
 * (`POST /api/platform/organizations`) - unlike
 * `autoCreateOrganizationForRestaurant`, `code` is supplied by the caller
 * (and checked for uniqueness here, since zod validation alone can't enforce
 * that against the database).
 */
export async function createOrganization(input: CreateOrganizationInput) {
  const code = input.code.trim().toUpperCase();

  const existing = await Organization.findOne({ where: { code } });
  if (existing) {
    throw ApiError.conflict('An organization with this code already exists');
  }

  const org = await Organization.create({
    name: input.name,
    code,
    contactEmail: input.contactEmail ?? null,
    contactPhone: input.contactPhone ?? null,
    country: input.country ?? 'India',
    isActive: true,
  });

  return toOrganizationSummary(org, []);
}

/**
 * Updates an Organization's contact details and/or active status.
 * Deliberately does NOT allow changing `name`'s role as a display label for
 * auto-created organizations or `code` at all - `code` is immutable once set,
 * the same discipline as Restaurant.slug (see models/Restaurant.ts) - so
 * nothing anywhere has to handle a "the code I'm pointing at just changed"
 * race.
 */
export async function updateOrganization(id: string, input: UpdateOrganizationInput) {
  const org = await Organization.findByPk(id);
  if (!org) {
    throw ApiError.notFound('Organization not found');
  }

  if (input.name !== undefined) org.name = input.name;
  if (input.contactEmail !== undefined) org.contactEmail = input.contactEmail;
  if (input.contactPhone !== undefined) org.contactPhone = input.contactPhone;
  if (input.country !== undefined) org.country = input.country;
  if (input.isActive !== undefined) org.isActive = input.isActive;

  await org.save();

  const restaurants = await Restaurant.findAll({ where: { organizationId: org.id } });
  return toOrganizationSummary(org, restaurants);
}
