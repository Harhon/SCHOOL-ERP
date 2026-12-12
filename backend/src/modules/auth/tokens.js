const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../../config/db');
const { permissionsFor } = require('../../config/permissions');
const { httpError } = require('../../utils/http');

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function cookieOptions() {
  const days = Number(process.env.REFRESH_TOKEN_DAYS || 7);
  const secure = process.env.COOKIE_SECURE === 'true';
  const sameSite = process.env.COOKIE_SAME_SITE || (secure ? 'none' : 'lax');
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/api/auth',
    maxAge: days * 24 * 60 * 60 * 1000,
  };
}

function signAccessToken(user) {
  return jwt.sign(
    {
      user_id: user.user_id,
      role: user.role,
      branch_id: user.branch_id,
      permissions: permissionsFor(user.role),
    },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: process.env.ACCESS_TOKEN_TTL || '15m' }
  );
}

async function insertRefreshToken(client, userId) {
  const raw = crypto.randomBytes(32).toString('base64url');
  const days = Number(process.env.REFRESH_TOKEN_DAYS || 7);
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  await client.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
    [userId, hashToken(raw), expiresAt]
  );
  return raw;
}

async function issueRefreshToken(userId) {
  const client = await pool.connect();
  try {
    const raw = await insertRefreshToken(client, userId);
    return raw;
  } finally {
    client.release();
  }
}

async function rotateRefreshToken(rawToken) {
  if (!rawToken) throw httpError(401, 'Unauthorized');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT rt.id, rt.expires_at, rt.revoked_at,
              u.id AS user_id, u.role, u.branch_id, u.is_active
       FROM refresh_tokens rt
       JOIN users u ON u.id = rt.user_id
       WHERE rt.token_hash = $1
       FOR UPDATE`,
      [hashToken(rawToken)]
    );
    const row = rows[0];
    if (!row || row.revoked_at || !row.is_active || new Date(row.expires_at).getTime() <= Date.now()) {
      throw httpError(401, 'Unauthorized');
    }
    await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [row.id]);
    const raw = await insertRefreshToken(client, row.user_id);
    await client.query('COMMIT');
    return {
      raw,
      user: {
        user_id: row.user_id,
        role: row.role,
        branch_id: row.branch_id,
      },
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* transaction may already be closed */
    }
    throw err;
  } finally {
    client.release();
  }
}

async function revokeRefreshToken(rawToken) {
  if (!rawToken) return;
  await pool.query(
    `UPDATE refresh_tokens SET revoked_at = now()
     WHERE token_hash = $1 AND revoked_at IS NULL`,
    [hashToken(rawToken)]
  );
}

module.exports = {
  cookieOptions,
  signAccessToken,
  issueRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
};
