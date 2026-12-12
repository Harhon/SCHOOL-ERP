const bcrypt = require('bcryptjs');
const { httpError } = require('../../utils/http');

/**
 * Determine initial parent password: explicit value, student DOB (DDMMYYYY), or default fallback.
 */
function resolveInitialPassword(dobIso, explicitPassword) {
  const custom = String(explicitPassword ?? '').trim();
  if (custom) {
    if (custom.length < 6) {
      throw httpError(400, 'Parent password must be at least 6 characters');
    }
    return custom;
  }
  const dobMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dobIso || ''));
  if (dobMatch) {
    return `${dobMatch[3]}${dobMatch[2]}${dobMatch[1]}`;
  }
  return process.env.DEFAULT_PARENT_PASSWORD || 'Parent@123';
}

/**
 * Resolve existing PARENT users by mobile or create new ones in batch.
 * Rejects mobiles already owned by non-PARENT accounts.
 */
async function resolveOrCreateParentUsers(client, branchId, parentSpecs) {
  const uniqueByMobile = new Map();
  for (const spec of parentSpecs) {
    if (!uniqueByMobile.has(spec.mobile)) {
      uniqueByMobile.set(spec.mobile, spec);
    }
  }

  const mobiles = Array.from(uniqueByMobile.keys());
  const result = new Map();
  if (mobiles.length === 0) return result;

  const existing = await client.query(
    `SELECT id, mobile, role, name
     FROM users
     WHERE mobile = ANY($1::varchar[])`,
    [mobiles]
  );

  for (const row of existing.rows) {
    if (row.role !== 'PARENT') {
      throw httpError(409, `Mobile ${row.mobile} is already registered to a ${row.role} account`);
    }
    result.set(row.mobile, { id: row.id, isNew: false, name: row.name });
  }

  const toCreate = [];
  for (const [mobile, spec] of uniqueByMobile.entries()) {
    if (!result.has(mobile)) {
      toCreate.push(spec);
    }
  }

  if (toCreate.length === 0) return result;

  // Reuse bcrypt hashes for identical initial passwords within the same batch.
  const hashCache = new Map();
  const hashes = [];
  for (const spec of toCreate) {
    let hash = hashCache.get(spec.password);
    if (!hash) {
      hash = await bcrypt.hash(spec.password, 10);
      hashCache.set(spec.password, hash);
    }
    hashes.push(hash);
  }

  const placeholders = [];
  const values = [];
  toCreate.forEach((spec, idx) => {
    const base = idx * 4;
    placeholders.push(`($${base + 1}, $${base + 2}, 'PARENT', $${base + 3}, $${base + 4})`);
    values.push(spec.mobile, hashes[idx], branchId, spec.name);
  });

  const inserted = await client.query(
    `INSERT INTO users (mobile, password_hash, role, branch_id, name)
     VALUES ${placeholders.join(', ')}
     RETURNING id, mobile, name`,
    values
  );

  inserted.rows.forEach((row, idx) => {
    result.set(row.mobile, {
      id: row.id,
      isNew: true,
      name: row.name,
      initialPassword: toCreate[idx].password,
    });
  });

  return result;
}

module.exports = { resolveInitialPassword, resolveOrCreateParentUsers };
