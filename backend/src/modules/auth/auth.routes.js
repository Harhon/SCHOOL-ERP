const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const express = require('express');
const pool = require('../../config/db');
const { asyncHandler, httpError } = require('../../utils/http');
const {
  cookieOptions,
  signAccessToken,
  issueRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
} = require('./tokens');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again in 5 minutes.' },
});

let dummyHashPromise;

function dummyHash() {
  if (!dummyHashPromise) dummyHashPromise = bcrypt.hash('not-a-real-password', 10);
  return dummyHashPromise;
}

router.post('/login', loginLimiter, asyncHandler(async (req, res) => {
  const mobile = String(req.body?.mobile || '').trim();
  const password = String(req.body?.password || '');
  if (!/^[0-9]{10}$/.test(mobile) || !password) {
    throw httpError(400, 'Enter a 10-digit mobile number and a password');
  }

  // One indexed lookup. users.mobile is unique.
  const { rows } = await pool.query(
    `SELECT id, password_hash, role, branch_id, is_active
     FROM users
     WHERE mobile = $1`,
    [mobile]
  );
  const user = rows[0];
  const hash = user ? user.password_hash : await dummyHash();
  const matches = await bcrypt.compare(password, hash);
  if (!user || !user.is_active || !matches) {
    throw httpError(401, 'Invalid mobile or password');
  }

  const sessionUser = {
    user_id: user.id,
    role: user.role,
    branch_id: user.branch_id,
  };
  const refresh = await issueRefreshToken(user.id);
  res.cookie('refresh_token', refresh, cookieOptions());
  res.json({ access_token: signAccessToken(sessionUser) });
}));

router.post('/refresh', asyncHandler(async (req, res) => {
  const rotated = await rotateRefreshToken(req.cookies?.refresh_token);
  res.cookie('refresh_token', rotated.raw, cookieOptions());
  res.json({ access_token: signAccessToken(rotated.user) });
}));

router.post('/logout', asyncHandler(async (req, res) => {
  await revokeRefreshToken(req.cookies?.refresh_token);
  res.clearCookie('refresh_token', cookieOptions());
  res.status(204).send();
}));

module.exports = router;
