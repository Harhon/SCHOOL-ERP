const { httpError } = require('../../utils/http');

/**
 * Derive two-digit year code (YY) from an ISO date string (YYYY-MM-DD).
 */
function yearYyFromDate(isoDateStr) {
  const match = /^(\d{4})-\d{2}-\d{2}$/.exec(String(isoDateStr || ''));
  if (!match) {
    throw httpError(400, 'Academic year start_date is invalid');
  }
  return match[1].slice(2);
}

/**
 * Atomically reserve `count` sequential BBBBYYNNNN admission numbers
 * inside an active database transaction.
 */
async function allocateAdmissionNumbers(client, branchId, branchCode, yearYy, count = 1) {
  if (!Number.isInteger(count) || count < 1) {
    throw httpError(400, 'Allocation count must be at least 1');
  }
  const { rows } = await client.query(
    `INSERT INTO admission_counters (branch_id, year_yy, last_seq)
     VALUES ($1, $2, $3)
     ON CONFLICT (branch_id, year_yy)
     DO UPDATE SET last_seq = admission_counters.last_seq + $3
     RETURNING last_seq`,
    [branchId, yearYy, count]
  );
  const endSeq = rows[0].last_seq;
  if (endSeq > 9999) {
    throw httpError(409, `Admission sequence limit (9999) reached for ${branchCode}${yearYy}`);
  }
  const startSeq = endSeq - count + 1;
  return Array.from({ length: count }, (_, idx) => (
    `${branchCode}${yearYy}${String(startSeq + idx).padStart(4, '0')}`
  ));
}

module.exports = { yearYyFromDate, allocateAdmissionNumbers };
