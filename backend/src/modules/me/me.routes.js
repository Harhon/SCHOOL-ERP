const express = require('express');
const pool = require('../../config/db');
const { requireAuth } = require('../../middlewares/auth');
const { asyncHandler } = require('../../utils/http');

const router = express.Router();

router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  let branchName = 'All branches';
  let branchCode = null;
  if (req.user.branch_id) {
    const { rows } = await pool.query(
      'SELECT name, code FROM branches WHERE id = $1',
      [req.user.branch_id]
    );
    branchName = rows[0]?.name || 'Unknown branch';
    branchCode = rows[0]?.code || null;
  }

  res.json({
    role: req.user.role,
    branch_id: req.user.branch_id,
    permissions: req.user.permissions,
    branch_name: branchName,
    branch_code: branchCode,
  });
}));

module.exports = router;
