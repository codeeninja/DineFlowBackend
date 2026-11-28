// Configuration consumed by sequelize-cli (db:migrate / db:seed).
// Deliberately plain CommonJS so sequelize-cli (which runs under Node, not
// ts-node) can load it directly without a build step.
const path = require('path');
const dotenv = require('dotenv');

const nodeEnv = process.env.NODE_ENV || 'development';

dotenv.config({ path: path.resolve(__dirname, '../../', `.env.${nodeEnv}`) });
dotenv.config({ path: path.resolve(__dirname, '../../', '.env') });

const base = {
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  dialect: 'postgres',
  logging: false,
};

module.exports = {
  development: base,
  test: base,
  production: {
    ...base,
    dialectOptions: process.env.DB_SSL === 'true'
      ? { ssl: { require: true, rejectUnauthorized: false } }
      : undefined,
  },
};
