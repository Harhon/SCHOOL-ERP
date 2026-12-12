const bcrypt = require('bcryptjs');
const express = require('express');
const pool = require('../../config/db');
const { requireAuth } = require('../../middlewares/auth');
const { requirePermission } = require('../../middlewares/rbac');
const { asyncHandler, httpError } = require('../../utils/http');
const { parsePagination, pageResult } = require('../../utils/pagination');
const { searchPattern } = require('../../utils/search');
const { assertUuid, requiredText } = require('../../utils/validate');

const router = express.Router();

router.use(requireAuth);

router.get('/me/children', requirePermission('children:read'), asyncHandler(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT s.id, s.admission_no, s.first_name, s.last_name, s.gender,
            s.date_of_birth, s.blood_group, s.status,
            sp.relation, sp.is_primary,
            b.code AS branch_code, b.name AS branch_name,
            en.academic_year_name, en.class_name, en.section_name, en.roll_no,
            CASE
              WHEN tr.bus_id IS NULL THEN NULL
              ELSE json_build_object(
                'bus_id', tr.bus_id,
                'bus_number', tr.bus_number,
                'vehicle_number', tr.vehicle_number,
                'driver_name', tr.driver_name,
                'driver_mobile', tr.driver_mobile,
                'route_name', tr.route_name,
                'stop_id', tr.stop_id,
                'stop_name', tr.stop_name,
                'stop_lat', tr.stop_lat,
                'stop_lng', tr.stop_lng,
                'pickup_time', tr.pickup_time,
                'drop_time', tr.drop_time,
                'lat', tr.lat,
                'lng', tr.lng,
                'speed', tr.speed,
                'last_seen_at', tr.last_seen_at,
                'is_live', tr.is_live
              )
            END AS transport
     FROM student_parents sp
     JOIN students s ON s.id = sp.student_id
     JOIN branches b ON b.id = s.branch_id
     LEFT JOIN LATERAL (
       SELECT y.name AS academic_year_name, c.name AS class_name,
              sec.name AS section_name, e.roll_no
       FROM student_enrollments e
       JOIN academic_years y ON y.id = e.academic_year_id
       JOIN classes c ON c.id = e.class_id
       JOIN sections sec ON sec.id = e.section_id
       WHERE e.student_id = s.id
       ORDER BY y.is_current DESC, y.start_date DESC
       LIMIT 1
     ) en ON true
     LEFT JOIN LATERAL (
       SELECT st.bus_id, st.stop_id,
              COALESCE(st.pickup_time, rs.pickup_time) AS pickup_time,
              COALESCE(st.drop_time, rs.drop_time) AS drop_time,
              bs.bus_number, bs.vehicle_number, bs.driver_name, bs.driver_mobile,
              rt.route_name,
              rs.stop_name, rs.lat::float8 AS stop_lat, rs.lng::float8 AS stop_lng,
              bl.lat::float8 AS lat, bl.lng::float8 AS lng, bl.speed::float8 AS speed,
              bl.last_seen_at,
              (bl.last_seen_at IS NOT NULL AND bl.last_seen_at >= now() - interval '60 seconds') AS is_live
       FROM student_transport st
       JOIN buses bs ON bs.id = st.bus_id
       JOIN route_stops rs ON rs.id = st.stop_id
       LEFT JOIN transport_routes rt ON rt.id = bs.route_id
       LEFT JOIN bus_locations bl ON bl.bus_id = bs.id
       WHERE st.student_id = s.id
       LIMIT 1
     ) tr ON true
     WHERE sp.parent_user_id = $1
     ORDER BY s.admission_no ASC`,
    [req.user.user_id]
  );

  res.json({ data: rows });
}));

router.get('/', requirePermission('parents:read'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const params = [];
  const where = [`u.role = 'PARENT'`];

  let scopedBranchId = null;
  if (req.user.role === 'SUPERADMIN') {
    if (req.query.branch_id) {
      scopedBranchId = assertUuid(req.query.branch_id, 'branch id');
    }
  } else {
    scopedBranchId = req.user.branch_id;
  }

  if (scopedBranchId) {
    params.push(scopedBranchId);
    where.push(
      `(u.branch_id = $${params.length}
        OR EXISTS (
          SELECT 1 FROM student_parents sp2
          JOIN students s2 ON s2.id = sp2.student_id
          WHERE sp2.parent_user_id = u.id AND s2.branch_id = $${params.length}
        ))`
    );
  }

  const pattern = searchPattern(req.query.q);
  if (pattern) {
    params.push(pattern);
    where.push(
      `(u.name ILIKE $${params.length} ESCAPE '\\'
        OR u.mobile ILIKE $${params.length} ESCAPE '\\'
        OR EXISTS (
          SELECT 1 FROM student_parents sp3
          JOIN students s3 ON s3.id = sp3.student_id
          WHERE sp3.parent_user_id = u.id
            AND (s3.admission_no ILIKE $${params.length} ESCAPE '\\'
                 OR (s3.first_name || ' ' || COALESCE(s3.last_name, '')) ILIKE $${params.length} ESCAPE '\\')
        ))`
    );
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const totalRes = await pool.query(
    `SELECT COUNT(*)::int AS total FROM users u ${whereSql}`,
    params
  );

  const dataRes = await pool.query(
    `SELECT u.id, u.name, u.mobile, u.branch_id, u.is_active, u.created_at,
            b.code AS branch_code, b.name AS branch_name,
            COALESCE(ch.children, '[]'::json) AS children
     FROM users u
     LEFT JOIN branches b ON b.id = u.branch_id
     LEFT JOIN LATERAL (
       SELECT json_agg(
         json_build_object(
           'id', s.id,
           'admission_no', s.admission_no,
           'first_name', s.first_name,
           'last_name', s.last_name,
           'status', s.status,
           'relation', sp.relation,
           'class_name', en.class_name,
           'section_name', en.section_name
         )
         ORDER BY s.admission_no ASC
       ) AS children
       FROM student_parents sp
       JOIN students s ON s.id = sp.student_id
       LEFT JOIN LATERAL (
         SELECT c.name AS class_name, sec.name AS section_name
         FROM student_enrollments e
         JOIN academic_years y ON y.id = e.academic_year_id
         JOIN classes c ON c.id = e.class_id
         JOIN sections sec ON sec.id = e.section_id
         WHERE e.student_id = s.id
         ORDER BY y.is_current DESC, y.start_date DESC
         LIMIT 1
       ) en ON true
       WHERE sp.parent_user_id = u.id
     ) ch ON true
     ${whereSql}
     ORDER BY u.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  res.json(pageResult(dataRes.rows, page, limit, totalRes.rows[0].total));
}));

router.patch('/:id', requirePermission('parents:write'), asyncHandler(async (req, res) => {
  const id = assertUuid(req.params.id, 'parent id');
  const existing = await pool.query(
    `SELECT id, name, mobile, branch_id, is_active
     FROM users
     WHERE id = $1 AND role = 'PARENT'`,
    [id]
  );
  if (!existing.rows[0]) throw httpError(404, 'Parent not found');

  if (req.user.role !== 'SUPERADMIN' && existing.rows[0].branch_id !== req.user.branch_id) {
    const childMatch = await pool.query(
      `SELECT 1 FROM student_parents sp
       JOIN students s ON s.id = sp.student_id
       WHERE sp.parent_user_id = $1 AND s.branch_id = $2
       LIMIT 1`,
      [id, req.user.branch_id]
    );
    if (!childMatch.rows[0]) {
      throw httpError(403, 'Cannot access another branch');
    }
  }

  const name = requiredText(req.body?.name ?? existing.rows[0].name, 'Parent name', 100);
  const isActive = req.body?.is_active !== undefined
    ? Boolean(req.body.is_active)
    : existing.rows[0].is_active;
  const newPassword = req.body?.new_password !== undefined
    ? String(req.body.new_password).trim()
    : '';
  if (newPassword && newPassword.length < 6) {
    throw httpError(400, 'New password must be at least 6 characters');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (newPassword) {
      const hash = await bcrypt.hash(newPassword, 10);
      await client.query(
        `UPDATE users
         SET name = $1, is_active = $2, password_hash = $3, updated_at = now()
         WHERE id = $4`,
        [name, isActive, hash, id]
      );
    } else {
      await client.query(
        `UPDATE users
         SET name = $1, is_active = $2, updated_at = now()
         WHERE id = $3`,
        [name, isActive, id]
      );
    }

    if (newPassword || !isActive) {
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [id]
      );
    }
    await client.query('COMMIT');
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

  const updated = await pool.query(
    `SELECT id, name, mobile, branch_id, is_active, created_at, updated_at
     FROM users
     WHERE id = $1`,
    [id]
  );
  res.json(updated.rows[0]);
}));

module.exports = router;
