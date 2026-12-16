import { UniqueConstraintError } from 'sequelize';
import { ShortLink } from '../models';
import { ApiError } from '../utils/ApiError';
import type { CreateShortLinkInput, UpdateShortLinkInput } from '../validation/shortLinkSchemas';

export async function listShortLinks(restaurantId: string) {
  return ShortLink.findAll({ where: { restaurantId }, order: [['createdAt', 'DESC']] });
}

export interface ShortLinkStats {
  totalLinks: number;
  activeLinks: number;
  totalClicks: number;
  topLink: { label: string; clickCount: number } | null;
}

export async function getShortLinkStats(restaurantId: string): Promise<ShortLinkStats> {
  const links = await ShortLink.findAll({ where: { restaurantId } });

  const totalLinks = links.length;
  const activeLinks = links.filter((l) => l.isActive).length;
  const totalClicks = links.reduce((sum, l) => sum + l.clickCount, 0);

  const topLink = links.reduce<ShortLink | null>((top, l) => {
    if (l.clickCount <= 0) return top;
    if (!top || l.clickCount > top.clickCount) return l;
    return top;
  }, null);

  return {
    totalLinks,
    activeLinks,
    totalClicks,
    topLink: topLink ? { label: topLink.label, clickCount: topLink.clickCount } : null,
  };
}

async function findShortLinkOrThrow(restaurantId: string, linkId: string): Promise<ShortLink> {
  const link = await ShortLink.findOne({ where: { id: linkId, restaurantId } });
  if (!link) {
    throw ApiError.notFound('Link not found');
  }
  return link;
}

export async function createShortLink(
  restaurantId: string,
  createdByUserId: string | null,
  input: CreateShortLinkInput,
): Promise<ShortLink> {
  // Slugs are globally unique (not scoped per restaurant) - see the model's
  // comment. Pre-check for a clear, immediate 409 in the common case; the
  // unique index is the real guard against a concurrent create racing past
  // this check (caught below).
  const existing = await ShortLink.findOne({ where: { slug: input.slug } });
  if (existing) {
    throw ApiError.conflict(`The short link "/l/${input.slug}" is already taken. Choose a different slug.`);
  }

  try {
    return await ShortLink.create({
      restaurantId,
      slug: input.slug,
      type: input.type,
      destinationUrl: input.destinationUrl,
      label: input.label,
      createdByUserId,
    });
  } catch (err) {
    if (err instanceof UniqueConstraintError) {
      throw ApiError.conflict(`The short link "/l/${input.slug}" is already taken. Choose a different slug.`);
    }
    throw err;
  }
}

export async function updateShortLink(
  restaurantId: string,
  linkId: string,
  input: UpdateShortLinkInput,
): Promise<ShortLink> {
  const link = await findShortLinkOrThrow(restaurantId, linkId);

  if (input.label !== undefined) link.label = input.label;
  if (input.destinationUrl !== undefined) link.destinationUrl = input.destinationUrl;
  if (input.isActive !== undefined) link.isActive = input.isActive;

  await link.save();
  return link;
}

export async function deleteShortLink(restaurantId: string, linkId: string): Promise<void> {
  const link = await findShortLinkOrThrow(restaurantId, linkId);
  await link.destroy();
}

/**
 * The public redirect's business logic (see publicShortLinkController.ts /
 * `GET /l/:slug`, mounted directly on the app outside `/api`). Looks the
 * slug up across ALL restaurants (slugs are global - see the model), atomically
 * increments the click counter, and returns the destination to redirect to.
 * Returns `null` for an unknown OR inactive slug - the controller turns
 * either case into the same 404, so a disabled link can't be distinguished
 * from one that never existed.
 */
export async function resolveSlugForRedirect(slug: string): Promise<string | null> {
  const link = await ShortLink.findOne({ where: { slug } });
  if (!link || !link.isActive) {
    return null;
  }

  await ShortLink.increment('clickCount', { by: 1, where: { id: link.id } });

  return link.destinationUrl;
}
