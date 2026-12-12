function parsePagination(query) {
  const pageRaw = Number.parseInt(query.page, 10);
  const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const limitRaw = Number.parseInt(query.limit, 10);
  let limit = Number.isInteger(limitRaw) ? limitRaw : 20;
  if (limit < 20) limit = 20;
  if (limit > 50) limit = 50;
  return { page, limit, offset: (page - 1) * limit };
}

function pageResult(rows, page, limit, total) {
  return { data: rows, page, limit, total };
}

module.exports = { parsePagination, pageResult };
