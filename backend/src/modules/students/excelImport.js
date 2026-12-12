const { Readable } = require('stream');
const ExcelJS = require('exceljs');
const { httpError } = require('../../utils/http');

const MAX_IMPORT_ROWS = 1000;

const TEMPLATE_COLUMNS = [
  { header: 'first_name', key: 'first_name', width: 18 },
  { header: 'last_name', key: 'last_name', width: 16 },
  { header: 'gender', key: 'gender', width: 10 },
  { header: 'date_of_birth', key: 'date_of_birth', width: 15 },
  { header: 'class_name', key: 'class_name', width: 14 },
  { header: 'section_name', key: 'section_name', width: 14 },
  { header: 'roll_no', key: 'roll_no', width: 10 },
  { header: 'parent_name', key: 'parent_name', width: 22 },
  { header: 'parent_mobile', key: 'parent_mobile', width: 15 },
  { header: 'relation', key: 'relation', width: 12 },
  { header: 'blood_group', key: 'blood_group', width: 12 },
  { header: 'pen_no', key: 'pen_no', width: 16 },
  { header: 'address', key: 'address', width: 28 },
];

const HEADER_ALIASES = {
  first_name: 'first_name',
  firstname: 'first_name',
  student_first_name: 'first_name',
  student_name: 'first_name',
  last_name: 'last_name',
  lastname: 'last_name',
  surname: 'last_name',
  gender: 'gender',
  sex: 'gender',
  date_of_birth: 'date_of_birth',
  dob: 'date_of_birth',
  class_name: 'class_name',
  class: 'class_name',
  section_name: 'section_name',
  section: 'section_name',
  roll_no: 'roll_no',
  rollno: 'roll_no',
  roll_number: 'roll_no',
  parent_name: 'parent_name',
  guardian_name: 'parent_name',
  father_name: 'parent_name',
  parent_mobile: 'parent_mobile',
  mobile: 'parent_mobile',
  phone: 'parent_mobile',
  relation: 'relation',
  blood_group: 'blood_group',
  pen_no: 'pen_no',
  pen: 'pen_no',
  address: 'address',
};

function normalizeHeader(raw) {
  const key = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
  return HEADER_ALIASES[key] || null;
}

function extractCellValue(raw) {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date) return raw;
  if (typeof raw === 'object') {
    if (raw.text !== undefined) return String(raw.text);
    if (Array.isArray(raw.richText)) return raw.richText.map((part) => part.text || '').join('');
    if (raw.result !== undefined) return extractCellValue(raw.result);
  }
  return String(raw);
}

function parseFlexibleDate(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return undefined;
    const yyyy = raw.getUTCFullYear();
    const mm = String(raw.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(raw.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  const text = String(raw).trim();
  if (!text) return null;

  let year;
  let month;
  let day;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else if (dmy) {
    day = Number(dmy[1]);
    month = Number(dmy[2]);
    year = Number(dmy[3]);
  } else {
    return undefined;
  }

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year
    || probe.getUTCMonth() + 1 !== month
    || probe.getUTCDate() !== day
  ) {
    return undefined;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

async function buildTemplateBuffer() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Students');
  sheet.columns = TEMPLATE_COLUMNS;
  sheet.getRow(1).font = { bold: true };
  sheet.addRow({
    first_name: 'Aarav',
    last_name: 'Reddy',
    gender: 'MALE',
    date_of_birth: '2016-05-14',
    class_name: 'Class 1',
    section_name: 'A',
    roll_no: '1',
    parent_name: 'Suresh Reddy',
    parent_mobile: '9876543210',
    relation: 'FATHER',
    blood_group: 'O+',
    pen_no: '',
    address: 'Kakinada, Andhra Pradesh',
  });

  const notes = workbook.addWorksheet('Instructions');
  notes.columns = [
    { header: 'Column', key: 'col', width: 18 },
    { header: 'Required', key: 'req', width: 12 },
    { header: 'Notes', key: 'note', width: 64 },
  ];
  notes.getRow(1).font = { bold: true };
  notes.addRows([
    { col: 'first_name', req: 'Yes', note: 'Student first name (max 80 chars)' },
    { col: 'last_name', req: 'No', note: 'Student last name / surname (max 80 chars)' },
    { col: 'gender', req: 'No', note: 'MALE, FEMALE, or OTHER' },
    { col: 'date_of_birth', req: 'No', note: 'YYYY-MM-DD or DD/MM/YYYY (used as DDMMYYYY default parent password)' },
    { col: 'class_name', req: 'Yes', note: 'Must match an existing class in the selected branch and academic year' },
    { col: 'section_name', req: 'Yes', note: 'Must match an existing section inside that class' },
    { col: 'roll_no', req: 'No', note: 'Temporary roll number inside the class/section' },
    { col: 'parent_name', req: 'Yes', note: 'Primary parent/guardian full name' },
    { col: 'parent_mobile', req: 'Yes', note: '10-digit mobile number (reuses existing parent account for siblings)' },
    { col: 'relation', req: 'No', note: 'FATHER, MOTHER, or GUARDIAN (defaults to GUARDIAN)' },
    { col: 'blood_group', req: 'No', note: 'Optional, e.g. O+, A+, B+' },
    { col: 'pen_no', req: 'No', note: 'Optional UDISE+ Permanent Education Number' },
    { col: 'address', req: 'No', note: 'Optional residential address' },
  ]);

  return workbook.xlsx.writeBuffer();
}

async function parseSpreadsheetRows(file) {
  if (!file || !file.buffer) {
    throw httpError(400, 'Upload an .xlsx or .csv file');
  }
  const name = String(file.originalname || '').toLowerCase();
  const workbook = new ExcelJS.Workbook();
  let sheet;
  try {
    if (name.endsWith('.csv') || file.mimetype === 'text/csv') {
      sheet = await workbook.csv.read(Readable.from(file.buffer));
    } else if (name.endsWith('.xlsx') || file.mimetype.includes('spreadsheetml')) {
      await workbook.xlsx.load(file.buffer);
      sheet = workbook.worksheets[0];
    } else {
      throw httpError(400, 'Only .xlsx and .csv files are supported');
    }
  } catch (err) {
    if (err.status) throw err;
    throw httpError(400, 'Could not read spreadsheet. Upload a valid .xlsx or .csv file');
  }

  if (!sheet || sheet.rowCount < 2) {
    throw httpError(400, 'Spreadsheet must include a header row and at least one student row');
  }

  const headerRow = sheet.getRow(1);
  const colMap = new Map();
  headerRow.eachCell((cell, colNumber) => {
    const mapped = normalizeHeader(extractCellValue(cell.value));
    if (mapped && !colMap.has(mapped)) {
      colMap.set(mapped, colNumber);
    }
  });

  for (const requiredCol of ['first_name', 'class_name', 'section_name', 'parent_name', 'parent_mobile']) {
    if (!colMap.has(requiredCol)) {
      throw httpError(400, `Missing required column: ${requiredCol}`);
    }
  }

  const rawRows = [];
  for (let r = 2; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const record = { rowNumber: r };
    let hasValue = false;
    for (const [field, colNumber] of colMap.entries()) {
      const value = extractCellValue(row.getCell(colNumber).value);
      const trimmed = value instanceof Date ? value : String(value).trim();
      if (trimmed !== '') hasValue = true;
      record[field] = trimmed;
    }
    if (!hasValue) continue;
    rawRows.push(record);
    if (rawRows.length > MAX_IMPORT_ROWS) {
      throw httpError(400, `Maximum ${MAX_IMPORT_ROWS} rows allowed per upload`);
    }
  }

  if (rawRows.length === 0) {
    throw httpError(400, 'Spreadsheet has no student data rows');
  }

  return rawRows;
}

/**
 * Validate parsed rows against the branch's academic year classes/sections.
 */
async function validateImportRows(pool, branchId, academicYearId, rawRows) {
  const { rows: sectionRows } = await pool.query(
    `SELECT c.id AS class_id, c.name AS class_name,
            s.id AS section_id, s.name AS section_name
     FROM classes c
     JOIN sections s ON s.class_id = c.id
     WHERE c.branch_id = $1 AND c.academic_year_id = $2`,
    [branchId, academicYearId]
  );

  const sectionLookup = new Map();
  for (const item of sectionRows) {
    const key = `${item.class_name.trim().toLowerCase()}||${item.section_name.trim().toLowerCase()}`;
    sectionLookup.set(key, item);
  }

  const seenInSheet = new Set();
  const validRows = [];
  const errors = [];

  for (const raw of rawRows) {
    const rowErrors = [];
    const firstName = String(raw.first_name || '').trim();
    const lastName = String(raw.last_name || '').trim() || null;
    const className = String(raw.class_name || '').trim();
    const sectionName = String(raw.section_name || '').trim();
    const rollNo = String(raw.roll_no || '').trim() || null;
    const parentName = String(raw.parent_name || '').trim();
    const parentMobile = String(raw.parent_mobile || '').replace(/\D/g, '');
    const relationRaw = String(raw.relation || 'GUARDIAN').trim().toUpperCase() || 'GUARDIAN';
    const genderRaw = String(raw.gender || '').trim().toUpperCase() || null;
    const bloodGroup = String(raw.blood_group || '').trim() || null;
    const penNo = String(raw.pen_no || '').trim() || null;
    const address = String(raw.address || '').trim() || null;
    const dob = parseFlexibleDate(raw.date_of_birth);

    if (!firstName || firstName.length > 80) rowErrors.push('first_name is required (max 80 chars)');
    if (lastName && lastName.length > 80) rowErrors.push('last_name must be 80 chars or fewer');
    if (genderRaw && !['MALE', 'FEMALE', 'OTHER'].includes(genderRaw)) {
      rowErrors.push('gender must be MALE, FEMALE, or OTHER');
    }
    if (dob === undefined) {
      rowErrors.push('date_of_birth must be YYYY-MM-DD or DD/MM/YYYY');
    }
    if (!className || !sectionName) {
      rowErrors.push('class_name and section_name are required');
    }
    if (!parentName || parentName.length > 100) {
      rowErrors.push('parent_name is required (max 100 chars)');
    }
    if (!/^[0-9]{10}$/.test(parentMobile)) {
      rowErrors.push('parent_mobile must be exactly 10 digits');
    }
    if (!['FATHER', 'MOTHER', 'GUARDIAN'].includes(relationRaw)) {
      rowErrors.push('relation must be FATHER, MOTHER, or GUARDIAN');
    }

    const sectionMatch = className && sectionName
      ? sectionLookup.get(`${className.toLowerCase()}||${sectionName.toLowerCase()}`)
      : null;
    if (className && sectionName && !sectionMatch) {
      rowErrors.push(`Class "${className}" / Section "${sectionName}" not found in this academic year`);
    }

    if (firstName && parentMobile) {
      const dedupeKey = `${parentMobile}||${firstName.toLowerCase()}||${(lastName || '').toLowerCase()}`;
      if (seenInSheet.has(dedupeKey)) {
        rowErrors.push('Duplicate student and parent_mobile in uploaded file');
      }
      seenInSheet.add(dedupeKey);
    }

    if (rowErrors.length > 0) {
      errors.push({
        row: raw.rowNumber,
        first_name: firstName,
        parent_mobile: parentMobile,
        message: rowErrors.join('; '),
      });
    } else {
      validRows.push({
        rowNumber: raw.rowNumber,
        first_name: firstName,
        last_name: lastName,
        gender: genderRaw,
        date_of_birth: dob,
        blood_group: bloodGroup,
        pen_no: penNo,
        address,
        class_id: sectionMatch.class_id,
        class_name: sectionMatch.class_name,
        section_id: sectionMatch.section_id,
        section_name: sectionMatch.section_name,
        roll_no: rollNo,
        parent_name: parentName,
        parent_mobile: parentMobile,
        relation: relationRaw,
      });
    }
  }

  return { validRows, errors };
}

module.exports = {
  MAX_IMPORT_ROWS,
  buildTemplateBuffer,
  parseSpreadsheetRows,
  validateImportRows,
};
