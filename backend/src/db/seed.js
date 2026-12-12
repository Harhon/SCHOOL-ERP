const bcrypt = require('bcryptjs');

async function seed(pool) {
  const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM users');
  if (rows[0].count > 0) return;

  const mobile = process.env.SEED_MOBILE || '';
  const password = process.env.SEED_PASSWORD || '';
  const name = process.env.SEED_NAME || 'Super Admin';

  if (!mobile || !password) {
    console.warn('No users exist and SEED_MOBILE or SEED_PASSWORD is empty. Skipping seed.');
    return;
  }
  if (!/^[0-9]{10}$/.test(mobile)) {
    throw new Error('SEED_MOBILE must be exactly 10 digits');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await pool.query(
    `INSERT INTO users (mobile, password_hash, role, branch_id, name)
     VALUES ($1, $2, 'SUPERADMIN', NULL, $3)`,
    [mobile, passwordHash, name]
  );
  console.log(`Seeded SUPERADMIN mobile ${mobile}`);
}

module.exports = { seed };
