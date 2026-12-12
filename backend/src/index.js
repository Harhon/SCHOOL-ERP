require('dotenv').config();

const { loadEnv } = require('./config/env');

loadEnv();

const pool = require('./config/db');
const { createApp } = require('./app');
const { migrate } = require('./db/migrate');
const { seed } = require('./db/seed');

async function main() {
  await migrate(pool);
  await seed(pool);
  const port = Number(process.env.PORT || 4000);
  const app = createApp();
  app.listen(port, () => {
    console.log(`API listening on http://localhost:${port}`);
  });
}

main().catch((err) => {
  if (err.code === '3D000') {
    console.error('Database not found. Create school_erp in pgAdmin, then start again.');
  } else if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND') {
    console.error('PostgreSQL is not reachable. Check that it is running and DATABASE_URL in backend/.env is correct.');
  } else {
    console.error(err.message || err);
  }
  process.exit(1);
});
