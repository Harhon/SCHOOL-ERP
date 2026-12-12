const { Pool, types } = require('pg');

// Keep DATE columns as YYYY-MM-DD strings so JSON does not shift the calendar day.
types.setTypeParser(1082, (value) => value);

const max = Math.min(30, Math.max(20, Number(process.env.DB_POOL_MAX || 20)));
const useSsl =
  process.env.DATABASE_SSL === 'true'
  || process.env.NODE_ENV === 'production';

// One shared pool for the process. Do not open a new Client per request.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  ssl: useSsl ? { rejectUnauthorized: false } : false,
});

pool.on('error', (err) => {
  console.error('Unexpected database pool error', err);
});

module.exports = pool;
