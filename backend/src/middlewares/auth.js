const jwt = require('jsonwebtoken');
const { httpError } = require('../utils/http');

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    next(httpError(401, 'Unauthorized'));
    return;
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
    if (!payload.user_id || !payload.role || !Array.isArray(payload.permissions)) {
      next(httpError(401, 'Unauthorized'));
      return;
    }
    req.user = {
      user_id: payload.user_id,
      role: payload.role,
      branch_id: payload.branch_id ?? null,
      permissions: payload.permissions,
    };
    next();
  } catch {
    next(httpError(401, 'Unauthorized'));
  }
}

module.exports = { requireAuth };
