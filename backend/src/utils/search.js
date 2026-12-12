function searchPattern(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`;
}

module.exports = { searchPattern };
