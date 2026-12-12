const { httpError } = require('../utils/http');

function requirePermission(permission) {
  return function checkPermission(req, res, next) {
    if (!req.user?.permissions?.includes(permission)) {
      next(httpError(403, 'Forbidden'));
      return;
    }
    next();
  };
}

module.exports = { requirePermission };
