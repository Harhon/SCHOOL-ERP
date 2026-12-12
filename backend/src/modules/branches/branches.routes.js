const express = require('express');
const pool = require('../../config/db');
const { requireAuth } = require('../../middlewares/auth');
const { requirePermission } = require('../../middlewares/rbac');
const { asyncHandler, httpError } = require('../../utils/http');
const { parsePagination, pageResult } = require('../../utils/pagination');
const { searchPattern } = require('../../utils/search');
const { assertUuid, requiredText, optionalText, branchCode } = require('../../utils/validate');

const router = express.Router();

router.use(requireAuth);

const columns = 'id, code, name, city, created_at, updated_at';

router.get('/', requirePermission('branches:read'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const params = [];
  const where = [];
  const pattern = searchPattern(req.query.q);
  if (pattern) {
    params.push(pattern);
    where.push(
      `(name ILIKE $${params.length} ESCAPE '\\' OR code ILIKE $${params.length} ESCAPE '\\' OR COALESCE(city, '') ILIKE $${params.length} ESCAPE '\\')`
    );
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await pool.query(`SELECT COUNT(*)::int AS total FROM branches ${whereSql}`, params);
  const data = await pool.query(
    `SELECT ${columns} FROM branches ${whereSql}
     ORDER BY code ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  res.json(pageResult(data.rows, page, limit, total.rows[0].total));
}));

router.get('/:id', requirePermission('branches:read'), asyncHandler(async (req, res) => {
  const id = assertUuid(req.params.id, 'branch id');
  const { rows } = await pool.query(`SELECT ${columns} FROM branches WHERE id = $1`, [id]);
  if (!rows[0]) throw httpError(404, 'Branch not found');
  res.json(rows[0]);
}));

router.post('/', requirePermission('branches:write'), asyncHandler(async (req, res) => {
  const code = branchCode(req.body?.code);
  const name = requiredText(req.body?.name, 'Branch name', 120);
  const city = optionalText(req.body?.city, 'City', 80);
  const { rows } = await pool.query(
    `INSERT INTO branches (code, name, city) VALUES ($1, $2, $3) RETURNING ${columns}`,
    [code, name, city]
  );
  res.status(201).json(rows[0]);
}));

router.patch('/:id', requirePermission('branches:write'), asyncHandler(async (req, res) => {
  const id = assertUuid(req.params.id, 'branch id');
  const code = branchCode(req.body?.code);
  const name = requiredText(req.body?.name, 'Branch name', 120);
  const city = optionalText(req.body?.city, 'City', 80);
  const { rows } = await pool.query(
    `UPDATE branches
     SET code = $1, name = $2, city = $3, updated_at = now()
     WHERE id = $4
     RETURNING ${columns}`,
    [code, name, city, id]
  );
  if (!rows[0]) throw httpError(404, 'Branch not found');
  res.json(rows[0]);
}));

router.delete('/:id', requirePermission('branches:write'), asyncHandler(async (req, res) => {
  const id = assertUuid(req.params.id, 'branch id');
  const { rowCount } = await pool.query('DELETE FROM branches WHERE id = $1', [id]);
  if (!rowCount) throw httpError(404, 'Branch not found');
  res.status(204).send();
}));

module.exports = router;
