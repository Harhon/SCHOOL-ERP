const { httpError } = require('./http');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertUuid(value, label) {
  if (!UUID_RE.test(String(value || ''))) {
    throw httpError(400, `Invalid ${label}`);
  }
  return String(value);
}

function requiredText(value, label, max) {
  const text = String(value ?? '').trim();
  if (!text) throw httpError(400, `${label} is required`);
  if (text.length > max) throw httpError(400, `${label} must be ${max} characters or fewer`);
  return text;
}

function optionalText(value, label, max) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (text.length > max) throw httpError(400, `${label} must be ${max} characters or fewer`);
  return text;
}

function branchCode(value) {
  const code = String(value ?? '').trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) {
    throw httpError(400, 'Branch code must be 4 letters, for example KAKD');
  }
  return code;
}

function isoDate(value, label) {
  const text = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw httpError(400, `${label} must be YYYY-MM-DD`);
  }
  return text;
}

function sortOrder(value) {
  if (value === undefined || value === null || value === '') return 0;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 1000) {
    throw httpError(400, 'Sort order must be a whole number from 0 to 1000');
  }
  return number;
}

function mobileNumber(value, label = 'Mobile number') {
  const digits = String(value ?? '').trim();
  if (!/^[0-9]{10}$/.test(digits)) {
    throw httpError(400, `${label} must be 10 digits`);
  }
  return digits;
}

function optionalIsoDate(value, label) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw httpError(400, `${label} must be YYYY-MM-DD`);
  }
  return text;
}

function optionalEnum(value, allowed, label) {
  const text = String(value ?? '').trim().toUpperCase();
  if (!text) return null;
  if (!allowed.includes(text)) {
    throw httpError(400, `${label} must be one of: ${allowed.join(', ')}`);
  }
  return text;
}

function requiredEnum(value, allowed, label) {
  const text = String(value ?? '').trim().toUpperCase();
  if (!text) throw httpError(400, `${label} is required`);
  if (!allowed.includes(text)) {
    throw httpError(400, `${label} must be one of: ${allowed.join(', ')}`);
  }
  return text;
}

function coordinate(value, min, max, label) {
  const num = Number(value);
  if (value === undefined || value === null || value === '' || !Number.isFinite(num) || num < min || num > max) {
    throw httpError(400, `${label} must be a number between ${min} and ${max}`);
  }
  return Number(num.toFixed(6));
}

function optionalCoordinate(value, min, max, label) {
  if (value === undefined || value === null || value === '') return null;
  return coordinate(value, min, max, label);
}

function optionalPositiveNumber(value, max, label) {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > max) {
    throw httpError(400, `${label} must be between 0 and ${max}`);
  }
  return num;
}

function optionalTimeText(value, label) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) {
    throw httpError(400, `${label} must be HH:MM (24-hour)`);
  }
  return text;
}

module.exports = {
  assertUuid,
  requiredText,
  optionalText,
  branchCode,
  isoDate,
  sortOrder,
  mobileNumber,
  optionalIsoDate,
  optionalEnum,
  requiredEnum,
  coordinate,
  optionalCoordinate,
  optionalPositiveNumber,
  optionalTimeText,
};
