function requireEnv(name) {
  if (!process.env[name]) {
    throw new Error(`Missing environment variable ${name}`);
  }
}

function loadEnv() {
  requireEnv('DATABASE_URL');
  requireEnv('JWT_ACCESS_SECRET');
  const poolMax = Number(process.env.DB_POOL_MAX || 20);
  if (!Number.isInteger(poolMax) || poolMax < 20 || poolMax > 30) {
    throw new Error('DB_POOL_MAX must be an integer from 20 to 30');
  }
}

module.exports = { loadEnv };
