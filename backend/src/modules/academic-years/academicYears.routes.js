const express = require('express');
const pool = require('../../config/db');
const { requireAuth } = require('../../middlewares/auth');
const { requirePermission } = require('../../middlewares/rbac');
const { asyncHandler, httpError } = require('../../utils/http');
const { parsePagination, pageResult } = require('../../utils/pagination');
const { searchPattern } = require('../../utils/search');
const { assertUuid, requiredText, isoDate } = require('../../utils/validate');
const { resolveBranchId, assertOwnBranch } = require('../../utils/scope');

const router = express.Router();

router.use(requireAuth);

const selectSql = `
  SELECT y.id, y.branch_id, y.name, y.start_date, y.end_date, y.is_current, y.created_at, y.updated_at,
         b.code AS branch_code, b.name AS branch_name
  FROM academic_years y
  JOIN branches b ON b.id = y.branch_id
`;

async function setCurrentYear(client, branchId, yearId) {
  await client.query(
    'UPDATE academic_years SET is_current = false, updated_at = now() WHERE branch_id = $1 AND id <> $2',
    [branchId, yearId]
  );
  await client.query(
    'UPDATE academic_years SET is_current = true, updated_at = now() WHERE id = $1',
    [yearId]
  );
}

router.get('/', requirePermission('academic_years:read'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const params = [];
  const where = [];

  if (req.user.role === 'SUPERADMIN') {
    if (req.query.branch_id) {
      params.push(assertUuid(req.query.branch_id, 'branch id'));
      where.push(`y.branch_id = $${params.length}`);
    }
  } else {
    params.push(req.user.branch_id);
    where.push(`y.branch_id = $${params.length}`);
  }

  const pattern = searchPattern(req.query.q);
  if (pattern) {
    params.push(pattern);
    where.push(
      `(y.name ILIKE $${params.length} ESCAPE '\\' OR b.code ILIKE $${params.length} ESCAPE '\\' OR b.name ILIKE $${params.length} ESCAPE '\\')`
    );
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const fromSql = 'FROM academic_years y JOIN branches b ON b.id = y.branch_id';
  const total = await pool.query(`SELECT COUNT(*)::int AS total ${fromSql} ${whereSql}`, params);
  const data = await pool.query(
    `${selectSql} ${whereSql}
     ORDER BY b.code ASC, y.start_date DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  res.json(pageResult(data.rows, page, limit, total.rows[0].total));
}));

router.get('/:id', requirePermission('academic_years:read'), asyncHandler(async (req, res) => {
  const id = assertUuid(req.params.id, 'academic year id');
  const { rows } = await pool.query(`${selectSql} WHERE y.id = $1`, [id]);
  if (!rows[0]) throw httpError(404, 'Academic year not found');
  assertOwnBranch(req, rows[0].branch_id);
  res.json(rows[0]);
}));

router.post('/', requirePermission('academic_years:write'), asyncHandler(async (req, res) => {
  const branchId = resolveBranchId(req, req.body?.branch_id);
  const name = requiredText(req.body?.name, 'Academic year name', 40);
  const startDate = isoDate(req.body?.start_date, 'Start date');
  const endDate = isoDate(req.body?.end_date, 'End date');
  if (endDate <= startDate) throw httpError(400, 'End date must be after the start date');
  const isCurrent = Boolean(req.body?.is_current);

  const branch = await pool.query('SELECT id FROM branches WHERE id = $1', [branchId]);
  if (!branch.rows[0]) throw httpError(400, 'Branch not found');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO academic_years (branch_id, name, start_date, end_date, is_current)
       VALUES ($1, $2, $3, $4, false)
       RETURNING id`,
      [branchId, name, startDate, endDate]
    );
    if (isCurrent) await setCurrentYear(client, branchId, inserted.rows[0].id);
    await client.query('COMMIT');
    const { rows } = await pool.query(`${selectSql} WHERE y.id = $1`, [inserted.rows[0].id]);
    res.status(201).json(rows[0]);
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    client.release();
  }
}));

router.patch('/:id', requirePermission('academic_years:write'), asyncHandler(async (req, res) => {
  const id = assertUuid(req.params.id, 'academic year id');
  const existing = await pool.query('SELECT id, branch_id FROM academic_years WHERE id = $1', [id]);
  if (!existing.rows[0]) throw httpError(404, 'Academic year not found');
  assertOwnBranch(req, existing.rows[0].branch_id);
  if (req.body?.branch_id && req.body.branch_id !== existing.rows[0].branch_id) {
    throw httpError(400, 'Branch cannot be changed');
  }

  const name = requiredText(req.body?.name, 'Academic year name', 40);
  const startDate = isoDate(req.body?.start_date, 'Start date');
  const endDate = isoDate(req.body?.end_date, 'End date');
  if (endDate <= startDate) throw httpError(400, 'End date must be after the start date');
  const isCurrent = Boolean(req.body?.is_current);
  const branchId = existing.rows[0].branch_id;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE academic_years
       SET name = $1, start_date = $2, end_date = $3, is_current = $4, updated_at = now()
       WHERE id = $5`,
      [name, startDate, endDate, false, id]
    );
    if (isCurrent) await setCurrentYear(client, branchId, id);
    await client.query('COMMIT');
    const { rows } = await pool.query(`${selectSql} WHERE y.id = $1`, [id]);
    res.json(rows[0]);
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    client.release();
  }
}));

router.delete('/:id', requirePermission('academic_years:write'), asyncHandler(async (req, res) => {
  const id = assertUuid(req.params.id, 'academic year id');
  const existing = await pool.query('SELECT id, branch_id FROM academic_years WHERE id = $1', [id]);
  if (!existing.rows[0]) throw httpError(404, 'Academic year not found');
  assertOwnBranch(req, existing.rows[0].branch_id);
  await pool.query('DELETE FROM academic_years WHERE id = $1', [id]);
  res.status(204).send();
}));

module.exports = router;
