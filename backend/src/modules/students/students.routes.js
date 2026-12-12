const express = require('express');
const multer = require('multer');
const pool = require('../../config/db');
const { requireAuth } = require('../../middlewares/auth');
const { requirePermission } = require('../../middlewares/rbac');
const { asyncHandler, httpError } = require('../../utils/http');
const { parsePagination, pageResult } = require('../../utils/pagination');
const { searchPattern } = require('../../utils/search');
const { resolveBranchId, assertOwnBranch } = require('../../utils/scope');
const {
  assertUuid,
  requiredText,
  optionalText,
  mobileNumber,
  optionalIsoDate,
  optionalEnum,
  requiredEnum,
} = require('../../utils/validate');
const { yearYyFromDate, allocateAdmissionNumbers } = require('./admissionNo');
const { resolveInitialPassword, resolveOrCreateParentUsers } = require('./parentAccounts');
const { buildTemplateBuffer, parseSpreadsheetRows, validateImportRows } = require('./excelImport');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

router.use(requireAuth);

async function resolvePlacementRefs(client, branchId, academicYearId, classId, sectionId) {
  const { rows } = await client.query(
    `SELECT b.id AS branch_id, b.code AS branch_code, b.name AS branch_name,
            y.id AS academic_year_id, y.name AS academic_year_name, y.start_date,
            c.id AS class_id, c.name AS class_name,
            sec.id AS section_id, sec.name AS section_name
     FROM branches b
     JOIN academic_years y ON y.id = $2 AND y.branch_id = b.id
     JOIN classes c ON c.id = $3 AND c.branch_id = b.id AND c.academic_year_id = y.id
     JOIN sections sec ON sec.id = $4 AND sec.class_id = c.id
     WHERE b.id = $1`,
    [branchId, academicYearId, classId, sectionId]
  );
  if (!rows[0]) {
    throw httpError(400, 'Branch, academic year, class, and section must match');
  }
  return rows[0];
}

async function resolveYearAndBranch(client, branchId, academicYearId) {
  const { rows } = await client.query(
    `SELECT b.id AS branch_id, b.code AS branch_code, b.name AS branch_name,
            y.id AS academic_year_id, y.name AS academic_year_name, y.start_date
     FROM branches b
     JOIN academic_years y ON y.id = $2 AND y.branch_id = b.id
     WHERE b.id = $1`,
    [branchId, academicYearId]
  );
  if (!rows[0]) {
    throw httpError(400, 'Academic year not found in the selected branch');
  }
  return rows[0];
}

async function loadStudentById(req, studentId) {
  const id = assertUuid(studentId, 'student id');
  const { rows } = await pool.query(
    `SELECT s.id, s.branch_id, s.admission_no, s.admission_year_yy,
            s.first_name, s.last_name, s.gender, s.date_of_birth,
            s.blood_group, s.pen_no, s.address, s.status,
            s.created_at, s.updated_at,
            b.code AS branch_code, b.name AS branch_name
     FROM students s
     JOIN branches b ON b.id = s.branch_id
     WHERE s.id = $1`,
    [id]
  );
  if (!rows[0]) throw httpError(404, 'Student not found');
  assertOwnBranch(req, rows[0].branch_id);

  const [enrollmentsRes, parentsRes] = await Promise.all([
    pool.query(
      `SELECT e.id, e.academic_year_id, e.class_id, e.section_id, e.roll_no,
              y.name AS academic_year_name, y.is_current,
              c.name AS class_name, sec.name AS section_name
       FROM student_enrollments e
       JOIN academic_years y ON y.id = e.academic_year_id
       JOIN classes c ON c.id = e.class_id
       JOIN sections sec ON sec.id = e.section_id
       WHERE e.student_id = $1
       ORDER BY y.start_date DESC`,
      [id]
    ),
    pool.query(
      `SELECT sp.parent_user_id, sp.relation, sp.is_primary,
              u.name, u.mobile, u.is_active
       FROM student_parents sp
       JOIN users u ON u.id = sp.parent_user_id
       WHERE sp.student_id = $1
       ORDER BY sp.is_primary DESC, sp.created_at ASC`,
      [id]
    ),
  ]);

  return {
    ...rows[0],
    enrollments: enrollmentsRes.rows,
    current_enrollment: enrollmentsRes.rows.find((e) => e.is_current) || enrollmentsRes.rows[0] || null,
    parents: parentsRes.rows,
  };
}

router.get('/', requirePermission('students:read'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const yearFilter = req.query.academic_year_id
    ? assertUuid(req.query.academic_year_id, 'academic year id')
    : null;

  const params = [yearFilter];
  const where = [];

  if (req.user.role === 'SUPERADMIN') {
    if (req.query.branch_id) {
      params.push(assertUuid(req.query.branch_id, 'branch id'));
      where.push(`s.branch_id = $${params.length}`);
    }
  } else {
    params.push(req.user.branch_id);
    where.push(`s.branch_id = $${params.length}`);
  }

  if (yearFilter) {
    where.push('en.academic_year_id IS NOT NULL');
  }
  if (req.query.class_id) {
    params.push(assertUuid(req.query.class_id, 'class id'));
    where.push(`en.class_id = $${params.length}`);
  }
  if (req.query.section_id) {
    params.push(assertUuid(req.query.section_id, 'section id'));
    where.push(`en.section_id = $${params.length}`);
  }
  if (req.query.status) {
    const status = requiredEnum(req.query.status, ['ACTIVE', 'INACTIVE', 'LEFT'], 'Status');
    params.push(status);
    where.push(`s.status = $${params.length}`);
  }

  const pattern = searchPattern(req.query.q);
  if (pattern) {
    params.push(pattern);
    where.push(
      `(s.admission_no ILIKE $${params.length} ESCAPE '\\'
        OR (s.first_name || ' ' || COALESCE(s.last_name, '')) ILIKE $${params.length} ESCAPE '\\'
        OR COALESCE(en.roll_no, '') ILIKE $${params.length} ESCAPE '\\'
        OR COALESCE(pr.parent_mobile, '') ILIKE $${params.length} ESCAPE '\\'
        OR COALESCE(pr.parent_name, '') ILIKE $${params.length} ESCAPE '\\')`
    );
  }

  const fromSql = `
    FROM students s
    JOIN branches b ON b.id = s.branch_id
    LEFT JOIN LATERAL (
      SELECT e.academic_year_id, e.class_id, e.section_id, e.roll_no,
             y.name AS academic_year_name, c.name AS class_name, sec.name AS section_name
      FROM student_enrollments e
      JOIN academic_years y ON y.id = e.academic_year_id
      JOIN classes c ON c.id = e.class_id
      JOIN sections sec ON sec.id = e.section_id
      WHERE e.student_id = s.id
        AND ($1::uuid IS NULL OR e.academic_year_id = $1::uuid)
      ORDER BY y.is_current DESC, y.start_date DESC
      LIMIT 1
    ) en ON true
    LEFT JOIN LATERAL (
      SELECT u.id AS parent_user_id, u.name AS parent_name, u.mobile AS parent_mobile, sp.relation
      FROM student_parents sp
      JOIN users u ON u.id = sp.parent_user_id
      WHERE sp.student_id = s.id
      ORDER BY sp.is_primary DESC, sp.created_at ASC
      LIMIT 1
    ) pr ON true
  `;

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const totalRes = await pool.query(`SELECT COUNT(*)::int AS total ${fromSql} ${whereSql}`, params);
  const dataRes = await pool.query(
    `SELECT s.id, s.branch_id, s.admission_no, s.first_name, s.last_name, s.gender,
            s.date_of_birth, s.blood_group, s.pen_no, s.status, s.created_at,
            b.code AS branch_code, b.name AS branch_name,
            en.academic_year_id, en.academic_year_name, en.class_id, en.class_name,
            en.section_id, en.section_name, en.roll_no,
            pr.parent_user_id, pr.parent_name, pr.parent_mobile, pr.relation
     ${fromSql}
     ${whereSql}
     ORDER BY s.admission_no DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  res.json(pageResult(dataRes.rows, page, limit, totalRes.rows[0].total));
}));

router.get('/import/template', requirePermission('students:write'), asyncHandler(async (req, res) => {
  const buffer = await buildTemplateBuffer();
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', 'attachment; filename="student-import-template.xlsx"');
  res.send(Buffer.from(buffer));
}));

router.post('/import/preview', requirePermission('students:write'), upload.single('file'), asyncHandler(async (req, res) => {
  const branchId = resolveBranchId(req, req.body?.branch_id);
  const academicYearId = assertUuid(req.body?.academic_year_id, 'academic year id');
  await resolveYearAndBranch(pool, branchId, academicYearId);

  const rawRows = await parseSpreadsheetRows(req.file);
  const { validRows, errors } = await validateImportRows(pool, branchId, academicYearId, rawRows);

  res.json({
    total_rows: rawRows.length,
    valid_count: validRows.length,
    error_count: errors.length,
    preview_rows: validRows.slice(0, 100),
    errors,
  });
}));

router.post('/import', requirePermission('students:write'), upload.single('file'), asyncHandler(async (req, res) => {
  const branchId = resolveBranchId(req, req.body?.branch_id);
  const academicYearId = assertUuid(req.body?.academic_year_id, 'academic year id');
  const refs = await resolveYearAndBranch(pool, branchId, academicYearId);
  const yearYy = yearYyFromDate(refs.start_date);

  const rawRows = await parseSpreadsheetRows(req.file);
  const { validRows, errors } = await validateImportRows(pool, branchId, academicYearId, rawRows);
  if (errors.length > 0) {
    res.status(400).json({
      error: `Found ${errors.length} validation error(s). Fix them and upload again.`,
      errors,
    });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const admissionNos = await allocateAdmissionNumbers(
      client,
      refs.branch_id,
      refs.branch_code,
      yearYy,
      validRows.length
    );

    const parentMap = await resolveOrCreateParentUsers(
      client,
      refs.branch_id,
      validRows.map((row) => ({
        mobile: row.parent_mobile,
        name: row.parent_name,
        password: resolveInitialPassword(row.date_of_birth),
      }))
    );

    const insertedStudentIds = [];
    const chunkSize = 400;
    for (let start = 0; start < validRows.length; start += chunkSize) {
      const slice = validRows.slice(start, start + chunkSize);
      const studentPlaceholders = [];
      const studentValues = [];

      slice.forEach((row, idx) => {
        const admNo = admissionNos[start + idx];
        const base = idx * 10;
        studentPlaceholders.push(
          `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10})`
        );
        studentValues.push(
          refs.branch_id,
          admNo,
          yearYy,
          row.first_name,
          row.last_name,
          row.gender,
          row.date_of_birth,
          row.blood_group,
          row.pen_no,
          row.address
        );
      });

      const insertedStudents = await client.query(
        `INSERT INTO students (
           branch_id, admission_no, admission_year_yy, first_name, last_name,
           gender, date_of_birth, blood_group, pen_no, address
         )
         VALUES ${studentPlaceholders.join(', ')}
         RETURNING id`,
        studentValues
      );

      const enrollPlaceholders = [];
      const enrollValues = [];
      const linkPlaceholders = [];
      const linkValues = [];

      slice.forEach((row, idx) => {
        const studentId = insertedStudents.rows[idx].id;
        insertedStudentIds.push(studentId);
        const eBase = idx * 6;
        enrollPlaceholders.push(
          `($${eBase + 1}, $${eBase + 2}, $${eBase + 3}, $${eBase + 4}, $${eBase + 5}, $${eBase + 6})`
        );
        enrollValues.push(
          studentId,
          refs.branch_id,
          academicYearId,
          row.class_id,
          row.section_id,
          row.roll_no
        );

        const parentInfo = parentMap.get(row.parent_mobile);
        const lBase = idx * 3;
        linkPlaceholders.push(`($${lBase + 1}, $${lBase + 2}, $${lBase + 3}, true)`);
        linkValues.push(studentId, parentInfo.id, row.relation);
      });

      await client.query(
        `INSERT INTO student_enrollments (
           student_id, branch_id, academic_year_id, class_id, section_id, roll_no
         ) VALUES ${enrollPlaceholders.join(', ')}`,
        enrollValues
      );

      await client.query(
        `INSERT INTO student_parents (student_id, parent_user_id, relation, is_primary)
         VALUES ${linkPlaceholders.join(', ')}
         ON CONFLICT (student_id, parent_user_id) DO NOTHING`,
        linkValues
      );
    }

    await client.query('COMMIT');

    let newParentsCount = 0;
    let reusedParentsCount = 0;
    for (const info of parentMap.values()) {
      if (info.isNew) newParentsCount += 1;
      else reusedParentsCount += 1;
    }

    res.status(201).json({
      created_count: insertedStudentIds.length,
      new_parents_count: newParentsCount,
      reused_parents_count: reusedParentsCount,
      first_admission_no: admissionNos[0],
      last_admission_no: admissionNos[admissionNos.length - 1],
    });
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

router.get('/:id', requirePermission('students:read'), asyncHandler(async (req, res) => {
  res.json(await loadStudentById(req, req.params.id));
}));

router.post('/', requirePermission('students:write'), asyncHandler(async (req, res) => {
  const branchId = resolveBranchId(req, req.body?.branch_id);
  const academicYearId = assertUuid(req.body?.academic_year_id, 'academic year id');
  const classId = assertUuid(req.body?.class_id, 'class id');
  const sectionId = assertUuid(req.body?.section_id, 'section id');

  const firstName = requiredText(req.body?.first_name, 'First name', 80);
  const lastName = optionalText(req.body?.last_name, 'Last name', 80);
  const gender = optionalEnum(req.body?.gender, ['MALE', 'FEMALE', 'OTHER'], 'Gender');
  const dateOfBirth = optionalIsoDate(req.body?.date_of_birth, 'Date of birth');
  const bloodGroup = optionalText(req.body?.blood_group, 'Blood group', 10);
  const penNo = optionalText(req.body?.pen_no, 'PEN number', 30);
  const address = optionalText(req.body?.address, 'Address', 300);
  const rollNo = optionalText(req.body?.roll_no, 'Roll number', 20);

  const parentName = requiredText(req.body?.parent_name, 'Parent name', 100);
  const parentMobile = mobileNumber(req.body?.parent_mobile, 'Parent mobile');
  const relation = optionalEnum(req.body?.relation, ['FATHER', 'MOTHER', 'GUARDIAN'], 'Relation') || 'GUARDIAN';
  const initialPassword = resolveInitialPassword(dateOfBirth, req.body?.parent_password);

  const refs = await resolvePlacementRefs(pool, branchId, academicYearId, classId, sectionId);
  const yearYy = yearYyFromDate(refs.start_date);

  const client = await pool.connect();
  let studentId;
  let parentInfo;
  try {
    await client.query('BEGIN');
    const [admissionNo] = await allocateAdmissionNumbers(client, refs.branch_id, refs.branch_code, yearYy, 1);
    const parentMap = await resolveOrCreateParentUsers(client, refs.branch_id, [
      { mobile: parentMobile, name: parentName, password: initialPassword },
    ]);
    parentInfo = parentMap.get(parentMobile);

    const insertedStudent = await client.query(
      `INSERT INTO students (
         branch_id, admission_no, admission_year_yy, first_name, last_name,
         gender, date_of_birth, blood_group, pen_no, address
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [refs.branch_id, admissionNo, yearYy, firstName, lastName, gender, dateOfBirth, bloodGroup, penNo, address]
    );
    studentId = insertedStudent.rows[0].id;

    await client.query(
      `INSERT INTO student_enrollments (
         student_id, branch_id, academic_year_id, class_id, section_id, roll_no
       ) VALUES ($1, $2, $3, $4, $5, $6)`,
      [studentId, refs.branch_id, academicYearId, classId, sectionId, rollNo]
    );

    await client.query(
      `INSERT INTO student_parents (student_id, parent_user_id, relation, is_primary)
       VALUES ($1, $2, $3, true)`,
      [studentId, parentInfo.id, relation]
    );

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

  const student = await loadStudentById(req, studentId);
  res.status(201).json({
    ...student,
    parent_account_created: parentInfo.isNew,
  });
}));

router.patch('/:id', requirePermission('students:write'), asyncHandler(async (req, res) => {
  const existing = await loadStudentById(req, req.params.id);

  const firstName = requiredText(req.body?.first_name ?? existing.first_name, 'First name', 80);
  const lastName = optionalText(
    req.body?.last_name !== undefined ? req.body.last_name : existing.last_name,
    'Last name',
    80
  );
  const gender = optionalEnum(
    req.body?.gender !== undefined ? req.body.gender : existing.gender,
    ['MALE', 'FEMALE', 'OTHER'],
    'Gender'
  );
  const dateOfBirth = optionalIsoDate(
    req.body?.date_of_birth !== undefined ? req.body.date_of_birth : existing.date_of_birth,
    'Date of birth'
  );
  const bloodGroup = optionalText(
    req.body?.blood_group !== undefined ? req.body.blood_group : existing.blood_group,
    'Blood group',
    10
  );
  const penNo = optionalText(
    req.body?.pen_no !== undefined ? req.body.pen_no : existing.pen_no,
    'PEN number',
    30
  );
  const address = optionalText(
    req.body?.address !== undefined ? req.body.address : existing.address,
    'Address',
    300
  );
  const status = requiredEnum(
    req.body?.status !== undefined ? req.body.status : existing.status,
    ['ACTIVE', 'INACTIVE', 'LEFT'],
    'Status'
  );

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE students
       SET first_name = $1, last_name = $2, gender = $3, date_of_birth = $4,
           blood_group = $5, pen_no = $6, address = $7, status = $8, updated_at = now()
       WHERE id = $9`,
      [firstName, lastName, gender, dateOfBirth, bloodGroup, penNo, address, status, existing.id]
    );

    if (req.body?.academic_year_id && req.body?.class_id && req.body?.section_id) {
      const academicYearId = assertUuid(req.body.academic_year_id, 'academic year id');
      const classId = assertUuid(req.body.class_id, 'class id');
      const sectionId = assertUuid(req.body.section_id, 'section id');
      const rollNo = optionalText(req.body?.roll_no, 'Roll number', 20);
      await resolvePlacementRefs(client, existing.branch_id, academicYearId, classId, sectionId);

      await client.query(
        `INSERT INTO student_enrollments (
           student_id, branch_id, academic_year_id, class_id, section_id, roll_no
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (student_id, academic_year_id)
         DO UPDATE SET class_id = EXCLUDED.class_id,
                       section_id = EXCLUDED.section_id,
                       roll_no = EXCLUDED.roll_no,
                       updated_at = now()`,
        [existing.id, existing.branch_id, academicYearId, classId, sectionId, rollNo]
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

  res.json(await loadStudentById(req, existing.id));
}));

router.delete('/:id', requirePermission('students:write'), asyncHandler(async (req, res) => {
  const existing = await loadStudentById(req, req.params.id);
  await pool.query('DELETE FROM students WHERE id = $1', [existing.id]);
  res.status(204).send();
}));

module.exports = router;
