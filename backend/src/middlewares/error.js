function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err.code === 'LIMIT_FILE_SIZE') {
    res.status(400).json({ error: 'Uploaded file must be 5 MB or smaller' });
    return;
  }
  if (err.code === '23505') {
    res.status(409).json({ error: 'Already exists' });
    return;
  }
  if (err.code === '23503') {
    res.status(409).json({ error: 'Cannot delete while related records exist' });
    return;
  }
  if (err.code === '23514') {
    res.status(400).json({ error: 'Value is not allowed' });
    return;
  }
  if (err.code === '22P02') {
    res.status(400).json({ error: 'Invalid value' });
    return;
  }

  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    error: status >= 500 && !err.expose ? 'Internal server error' : err.message,
  });
}

module.exports = { errorHandler };
