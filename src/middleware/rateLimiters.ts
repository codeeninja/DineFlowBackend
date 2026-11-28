import rateLimit from 'express-rate-limit';

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: 'Too many attempts, please try again later.' } },
});

// Covers the public, unauthenticated group-ordering OTP endpoints
// (start/verify create-group and join-group) - per-IP throttling that sits
// alongside (not instead of) the per-phone-per-table resend cooldown and
// per-request attempt cap enforced in groupOrderService.ts itself. Kept
// generous (unlike authRateLimiter) because many customers at a busy
// restaurant legitimately share one IP (restaurant WiFi/NAT) and each table
// turn creates/joins a fresh group - start+verify pairs add up quickly.
export const otpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: 'Too many attempts, please try again later.' } },
});
