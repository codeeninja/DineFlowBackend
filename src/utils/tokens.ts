import crypto from 'crypto';

/**
 * Generates a cryptographically random, URL-safe token plus a SHA-256 hash of
 * it. Only the hash is ever persisted (for refresh tokens and password reset
 * tokens); the raw token is handed to the client/cookie and never stored.
 */
export function generateOpaqueToken(bytes = 48): { token: string; hash: string } {
  const token = crypto.randomBytes(bytes).toString('base64url');
  const hash = hashOpaqueToken(token);
  return { token, hash };
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
