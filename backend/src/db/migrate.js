const fs = require('fs');
const path = require('path');

async function migrate(pool) {
  const sqlPath = path.join(__dirname, '../../../schema.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  await pool.query(sql);
}

module.exports = { migrate };
