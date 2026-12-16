import { randomBytes } from 'crypto';
import { Op } from 'sequelize';
import {
  sequelize,
  User,
  Restaurant,
  Organization,
  RestaurantBranch,
  RestaurantPaymentMethod,
  RestaurantUser,
  Role,
  RefreshToken,
} from '../models';
import { PAYMENT_METHODS } from '../models/Payment';
import { ApiError } from '../utils/ApiError';
import { hashPassword, verifyPassword } from '../utils/password';
import { signAccessToken } from '../utils/jwt';
import { generateOpaqueToken, hashOpaqueToken } from '../utils/tokens';
import { parseDurationMs } from '../utils/duration';
import { env } from '../config/env';
import { autoCreateOrganizationForRestaurant } from './organizationService';
import type { RegisterInput, LoginInput } from '../validation/authSchemas';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

async function generateUniqueSlug(restaurantName: string): Promise<string> {
  const base = slugify(restaurantName) || 'restaurant';
  let candidate = base;
  let attempt = 0;
  // Practically this loop runs 0-1 times; bounded to avoid any infinite loop.
  while (attempt < 25) {
    const existing = await Restaurant.findOne({ where: { slug: candidate } });
    if (!existing) return candidate;
    attempt += 1;
    candidate = `${base}-${randomBytes(3).toString('hex')}`;
  }
  throw ApiError.internal('Could not generate a unique restaurant slug');
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  user: ReturnType<User['toSafeJSON']>;
}

export interface CreateRestaurantAndOwnerInput {
  restaurantName: string;
  ownerName: string;
  email: string;
  password: string;
  phone?: string;
  // Optional: platform-only. When set, attaches the new restaurant to this
  // EXISTING Organization (one company/brand owning multiple restaurants).
  // The public self-signup flow (`registerRestaurantAndOwner`) never sets
  // this - every self-registered restaurant always takes the "omitted"
  // branch below, same as before Organizations existed. See
  // restaurantService.provisionRestaurant and
  // validation/platformSchemas.ts's `createRestaurantSchema`.
  organizationId?: string;
}

/**
 * The transactional core shared by the public self-service registration flow
 * (`registerRestaurantAndOwner` below, called from `POST /api/auth/register`)
 * and the super-admin-triggered provisioning flow
 * (`restaurantService.provisionRestaurant`, called from
 * `POST /api/platform/restaurants`): create a Restaurant, its Main Branch,
 * its first Owner User, and the RestaurantUser row linking them, all in one
 * transaction. Does NOT issue any session tokens - callers decide whether the
 * new owner should be logged in immediately (self-service) or not
 * (super-admin provisioning on someone else's behalf).
 *
 * Every restaurant created here always ends up with an `organizationId`: if
 * the caller passed one, it must already exist (404 otherwise); if not, a
 * brand-new single-restaurant Organization is auto-created in the same
 * transaction (see organizationService.autoCreateOrganizationForRestaurant).
 * This keeps "every restaurant has an organization" true for both creation
 * paths without changing `POST /api/auth/register`'s own request/response
 * shape at all - it never has an `organizationId` to pass, so it always takes
 * the auto-create branch, exactly preserving today's "every new restaurant is
 * its own thing" behavior.
 */
export async function createRestaurantAndOwner(
  input: CreateRestaurantAndOwnerInput,
): Promise<{ user: User; restaurant: Restaurant }> {
  const email = input.email.trim().toLowerCase();

  const existingUser = await User.findOne({ where: { email } });
  if (existingUser) {
    throw ApiError.conflict('An account with this email already exists');
  }

  const ownerRole = await Role.findOne({ where: { name: 'owner' } });
  if (!ownerRole) {
    throw ApiError.internal('Owner role is not seeded. Run the database seeders.');
  }

  const passwordHash = await hashPassword(input.password);
  const slug = await generateUniqueSlug(input.restaurantName);

  return sequelize.transaction(async (transaction) => {
    let organizationId = input.organizationId;
    if (organizationId) {
      const organization = await Organization.findByPk(organizationId, { transaction });
      if (!organization) {
        throw ApiError.notFound('Organization not found');
      }
    } else {
      const organization = await autoCreateOrganizationForRestaurant(input.restaurantName, transaction);
      organizationId = organization.id;
    }

    const restaurant = await Restaurant.create(
      { name: input.restaurantName, slug, email, phone: input.phone ?? null, organizationId },
      { transaction },
    );

    await RestaurantBranch.create(
      { restaurantId: restaurant.id, name: 'Main Branch', address: null, isMain: true },
      { transaction },
    );

    // Settings module: every restaurant starts with one row per payment
    // method (cash/card/upi/online), all enabled by default, so a brand-new
    // restaurant's Settings > Payment methods list is never empty - see
    // server/src/services/settingsService.ts and the backfill in
    // server/src/migrations/20261203100002-create-restaurant-payment-methods.js
    // (which covers restaurants that predate this).
    await RestaurantPaymentMethod.bulkCreate(
      PAYMENT_METHODS.map((method, index) => ({
        restaurantId: restaurant.id,
        method,
        isEnabled: true,
        displayOrder: index,
      })),
      { transaction },
    );

    const user = await User.create(
      { name: input.ownerName, email, passwordHash, isActive: true, isSuperAdmin: false },
      { transaction },
    );

    await RestaurantUser.create(
      { restaurantId: restaurant.id, userId: user.id, roleId: ownerRole.id, isActive: true },
      { transaction },
    );

    return { user, restaurant };
  });
}

// Issues a brand-new session (new refresh-token row) without touching any of
// this user's other active sessions - this is what lets the same account be
// logged in from more than one tab/device at once. See RefreshToken.ts.
async function issueTokens(user: User): Promise<{ accessToken: string; refreshToken: string }> {
  const accessToken = signAccessToken({ sub: user.id, isSuperAdmin: user.isSuperAdmin });

  const { token: refreshToken, hash } = generateOpaqueToken();
  const expiresAt = new Date(Date.now() + parseDurationMs(env.jwt.refreshExpiresIn));

  await RefreshToken.create({ userId: user.id, tokenHash: hash, expiresAt });

  return { accessToken, refreshToken };
}

export async function registerRestaurantAndOwner(input: RegisterInput): Promise<AuthResult> {
  const { user } = await createRestaurantAndOwner(input);

  const tokens = await issueTokens(user);

  return { ...tokens, user: user.toSafeJSON() };
}

export async function login(input: LoginInput): Promise<AuthResult> {
  const email = input.email.trim().toLowerCase();
  const user = await User.findOne({ where: { email } });

  // Always compare against *something* to keep timing roughly constant
  // whether or not the account exists, and never reveal which part failed.
  const passwordHash = user?.passwordHash ?? '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidin';
  const passwordMatches = await verifyPassword(input.password, passwordHash);

  if (!user || !user.isActive || !passwordMatches) {
    throw ApiError.unauthorized('Invalid email or password');
  }

  const tokens = await issueTokens(user);
  return { ...tokens, user: user.toSafeJSON() };
}

export async function refreshSession(refreshTokenRaw: string): Promise<AuthResult> {
  const hash = hashOpaqueToken(refreshTokenRaw);
  const existing = await RefreshToken.findOne({ where: { tokenHash: hash } });

  if (!existing || !existing.isActive()) {
    throw ApiError.unauthorized('Invalid or expired refresh token');
  }

  const user = await User.findByPk(existing.userId);
  if (!user || !user.isActive) {
    throw ApiError.unauthorized('Invalid or expired refresh token');
  }

  // Rotate: revoke *this session's* token and issue a new one for it. Other
  // sessions' rows are untouched, so a second tab/device stays logged in.
  existing.revokedAt = new Date();
  await existing.save();

  const tokens = await issueTokens(user);
  return { ...tokens, user: user.toSafeJSON() };
}

export async function logout(refreshTokenRaw: string | undefined): Promise<void> {
  if (!refreshTokenRaw) return;
  const hash = hashOpaqueToken(refreshTokenRaw);
  const existing = await RefreshToken.findOne({ where: { tokenHash: hash } });
  if (!existing || existing.revokedAt) return;
  existing.revokedAt = new Date();
  await existing.save();
}

export async function requestPasswordReset(email: string): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ where: { email: normalizedEmail } });

  // Always behave the same way externally to avoid leaking whether an
  // account exists for this email.
  if (!user) return;

  const { token, hash } = generateOpaqueToken(32);
  user.passwordResetTokenHash = hash;
  user.passwordResetExpiresAt = new Date(Date.now() + env.passwordResetTokenTtlMinutes * 60 * 1000);
  await user.save();

  const resetLink = `${env.clientUrl}/reset-password?token=${token}`;

  // No email provider is configured yet. This console log makes that
  // explicit instead of silently pretending an email was sent - wire up a
  // real provider (SendGrid, SES, Postmark, etc.) before shipping to
  // production. See README "Email delivery" section.
  // eslint-disable-next-line no-console
  console.log(
    `[email:stub] Would send password reset email to ${user.email} from ${env.emailFrom}. Reset link: ${resetLink} (expires in ${env.passwordResetTokenTtlMinutes} minutes)`,
  );
}

export async function resetPassword(tokenRaw: string, newPassword: string): Promise<void> {
  const hash = hashOpaqueToken(tokenRaw);
  const user = await User.findOne({ where: { passwordResetTokenHash: hash } });

  if (!user || !user.passwordResetExpiresAt || user.passwordResetExpiresAt.getTime() < Date.now()) {
    throw ApiError.badRequest('Invalid or expired password reset token');
  }

  user.passwordHash = await hashPassword(newPassword);
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  await user.save();

  // Unlike a normal login/refresh (which only touches its own session), a
  // password reset revokes *every* active session on the account - the
  // whole point of resetting a password is to kick out anyone else who had
  // access.
  await RefreshToken.update(
    { revokedAt: new Date() },
    { where: { userId: user.id, revokedAt: { [Op.is]: null } } },
  );
}

export async function getUserWithMemberships(userId: string) {
  const user = await User.findByPk(userId, {
    include: [
      {
        model: RestaurantUser,
        as: 'restaurantMemberships',
        include: [
          { model: Restaurant, as: 'restaurant' },
          { model: Role, as: 'role' },
        ],
      },
    ],
  });

  if (!user) throw ApiError.notFound('User not found');
  return user;
}
