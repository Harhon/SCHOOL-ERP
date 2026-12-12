const { httpError } = require('./http');
const { assertUuid } = require('./validate');

function resolveBranchId(req, requested) {
  if (req.user.role === 'SUPERADMIN') {
    if (!requested) throw httpError(400, 'branch_id is required');
    return assertUuid(requested, 'branch id');
  }
  if (requested && requested !== req.user.branch_id) {
    throw httpError(403, 'Cannot access another branch');
  }
  return req.user.branch_id;
}

function assertOwnBranch(req, branchId) {
  if (req.user.role === 'SUPERADMIN') return;
  if (branchId !== req.user.branch_id) {
    throw httpError(403, 'Cannot access another branch');
  }
}

module.exports = { resolveBranchId, assertOwnBranch };
