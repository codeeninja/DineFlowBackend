import path from 'path';
import dotenv from 'dotenv';

const nodeEnv = process.env.NODE_ENV || 'development';

// Load environment-specific file first (e.g. .env.test), then fall back to
// the generic .env for any keys it doesn't define.
dotenv.config({ path: path.resolve(__dirname, '../../', `.env.${nodeEnv}`) });
dotenv.config({ path: path.resolve(__dirname, '../../', '.env') });

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const env = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port: Number(process.env.PORT || 4000),

  db: {
    host: required('DB_HOST', 'localhost'),
    port: Number(required('DB_PORT', '5432')),
    name: required('DB_NAME'),
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    // Render (and most managed Postgres hosts) require SSL, with a
    // self-signed chain that needs rejectUnauthorized:false - mirrors
    // config/config.js's sequelize-cli production block.
    ssl: process.env.DB_SSL === 'true',
  },

  jwt: {
    accessSecret: required('JWT_ACCESS_SECRET'),
    refreshSecret: required('JWT_REFRESH_SECRET'),
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },

  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  cookieSecure: process.env.COOKIE_SECURE === 'true',

  passwordResetTokenTtlMinutes: Number(process.env.PASSWORD_RESET_TOKEN_TTL_MINUTES || 30),

  emailFrom: process.env.EMAIL_FROM || 'no-reply@dineflow.local',

  // Group-ordering phone OTP (see groupOrderService.ts). No real SMS
  // provider is configured yet - same situation as `emailFrom` above before
  // a real email provider is wired up.
  otp: {
    ttlMinutes: Number(process.env.OTP_TTL_MINUTES || 5),
    resendCooldownSeconds: Number(process.env.OTP_RESEND_COOLDOWN_SECONDS || 30),
    maxAttempts: Number(process.env.OTP_MAX_ATTEMPTS || 5),
  },

  // A dine-in table session left open this long is almost certainly stale
  // (the party left and staff forgot to close it out) rather than a
  // genuinely 3.5+ hour sitting - see services/tableSessionAutoClose.ts.
  tableSessionAutoClose: {
    maxHours: Number(process.env.TABLE_SESSION_AUTO_CLOSE_HOURS || 3.5),
    checkIntervalMinutes: Number(process.env.TABLE_SESSION_AUTO_CLOSE_CHECK_MINUTES || 5),
  },

  // Groq AI integration (menu description drafting, upsell suggestions,
  // voice-order parsing - see services/aiService.ts). Deliberately NOT
  // `required()`: an unconfigured key must degrade every AI feature to a
  // safe no-op rather than crash the whole server at startup.
  groq: {
    apiKey: process.env.GROQ_API_KEY || '',
  },
};
