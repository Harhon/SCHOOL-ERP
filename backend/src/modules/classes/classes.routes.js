const express = require('express');
const pool = require('../../config/db');
const { requireAuth } = require('../../middlewares/auth');
const { requirePermission } = require('../../middlewares/rbac');
const { asyncHandler, httpError } = require('../../utils/http');
const { parsePagination, pageResult } = require('../../utils/pagination');
const { searchPattern } = require('../../utils/search');
const { assertUuid, requiredText, sortOrder } = require('../../utils/validate');
const { assertOwnBranch } = require('../../utils/scope');

const router = express.Router();

router.use(requireAuth);

const selectSql = `
  SELECT c.id, c.branch_id, c.academic_year_id, c.name, c.sort_order, c.created_at, c.updated_at,
         b.code AS branch_code, b.name AS branch_name,
         y.name AS academic_year_name
  FROM classes c
  JOIN branches b ON b.id = c.branch_id
  JOIN academic_years y ON y.id = c.academic_year_id
`;

async function loadClass(req, classId) {
  const id = assertUuid(classId, 'class id');
  const { rows } = await pool.query(`${selectSql} WHERE c.id = $1`, [id]);
  if (!rows[0]) throw httpError(404, 'Class not found');
  assertOwnBranch(req, rows[0].branch_id);
  return rows[0];
}

router.get('/', requirePermission('classes:read'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const params = [];
  const where = [];

  if (req.user.role === 'SUPERADMIN') {
    if (req.query.branch_id) {
      params.push(assertUuid(req.query.branch_id, 'branch id'));
      where.push(`c.branch_id = $${params.length}`);
    }
  } else {
    params.push(req.user.branch_id);
    where.push(`c.branch_id = $${params.length}`);
  }

  if (req.query.academic_year_id) {
    params.push(assertUuid(req.query.academic_year_id, 'academic year id'));
    where.push(`c.academic_year_id = $${params.length}`);
  }

  const pattern = searchPattern(req.query.q);
  if (pattern) {
    params.push(pattern);
    where.push(`c.name ILIKE $${params.length} ESCAPE '\\'`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const fromSql = `FROM classes c
    JOIN branches b ON b.id = c.branch_id
    JOIN academic_years y ON y.id = c.academic_year_id`;
  const total = await pool.query(`SELECT COUNT(*)::int AS total ${fromSql} ${whereSql}`, params);
  const data = await pool.query(
    `${selectSql} ${whereSql}
     ORDER BY c.sort_order ASC, c.name ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  res.json(pageResult(data.rows, page, limit, total.rows[0].total));
}));

router.post('/', requirePermission('classes:write'), asyncHandler(async (req, res) => {
  const yearId = assertUuid(req.body?.academic_year_id, 'academic year id');
  const name = requiredText(req.body?.name, 'Class name', 40);
  const order = sortOrder(req.body?.sort_order);
  const year = await pool.query('SELECT id, branch_id FROM academic_years WHERE id = $1', [yearId]);
  if (!year.rows[0]) throw httpError(400, 'Academic year not found');
  assertOwnBranch(req, year.rows[0].branch_id);
  if (req.body?.branch_id && req.body.branch_id !== year.rows[0].branch_id) {
    throw httpError(400, 'Class branch must match the academic year');
  }

  const inserted = await pool.query(
    `INSERT INTO classes (branch_id, academic_year_id, name, sort_order)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [year.rows[0].branch_id, yearId, name, order]
  );
  const row = await loadClass(req, inserted.rows[0].id);
  res.status(201).json(row);
}));

router.get('/:classId/sections', requirePermission('sections:read'), asyncHandler(async (req, res) => {
  const schoolClass = await loadClass(req, req.params.classId);
  const { rows } = await pool.query(
    `SELECT id, class_id, name, created_at
     FROM sections
     WHERE class_id = $1
     ORDER BY name ASC`,
    [schoolClass.id]
  );
  res.json({ data: rows });
}));

router.post('/:classId/sections', requirePermission('sections:write'), asyncHandler(async (req, res) => {
  const schoolClass = await loadClass(req, req.params.classId);
  const name = requiredText(req.body?.name, 'Section name', 20);
  const { rows } = await pool.query(
    `INSERT INTO sections (class_id, name) VALUES ($1, $2)
     RETURNING id, class_id, name, created_at`,
    [schoolClass.id, name]
  );
  res.status(201).json(rows[0]);
}));

router.patch('/:classId/sections/:sectionId', requirePermission('sections:write'), asyncHandler(async (req, res) => {
  const schoolClass = await loadClass(req, req.params.classId);
  const sectionId = assertUuid(req.params.sectionId, 'section id');
  const name = requiredText(req.body?.name, 'Section name', 20);
  const { rows } = await pool.query(
    `UPDATE sections
     SET name = $1, updated_at = now()
     WHERE id = $2 AND class_id = $3
     RETURNING id, class_id, name, created_at`,
    [name, sectionId, schoolClass.id]
  );
  if (!rows[0]) throw httpError(404, 'Section not found');
  res.json(rows[0]);
}));

router.delete('/:classId/sections/:sectionId', requirePermission('sections:write'), asyncHandler(async (req, res) => {
  const schoolClass = await loadClass(req, req.params.classId);
  const sectionId = assertUuid(req.params.sectionId, 'section id');
  const { rowCount } = await pool.query(
    'DELETE FROM sections WHERE id = $1 AND class_id = $2',
    [sectionId, schoolClass.id]
  );
  if (!rowCount) throw httpError(404, 'Section not found');
  res.status(204).send();
}));

router.get('/:classId', requirePermission('classes:read'), asyncHandler(async (req, res) => {
  res.json(await loadClass(req, req.params.classId));
}));

router.patch('/:classId', requirePermission('classes:write'), asyncHandler(async (req, res) => {
  const existing = await loadClass(req, req.params.classId);
  const name = requiredText(req.body?.name, 'Class name', 40);
  const order = sortOrder(req.body?.sort_order);
  await pool.query(
    `UPDATE classes SET name = $1, sort_order = $2, updated_at = now() WHERE id = $3`,
    [name, order, existing.id]
  );
  res.json(await loadClass(req, existing.id));
}));

router.delete('/:classId', requirePermission('classes:write'), asyncHandler(async (req, res) => {
  const existing = await loadClass(req, req.params.classId);
  await pool.query('DELETE FROM classes WHERE id = $1', [existing.id]);
  res.status(204).send();
}));

module.exports = router;
