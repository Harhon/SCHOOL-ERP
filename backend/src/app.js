const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { errorHandler } = require('./middlewares/error');
const authRoutes = require('./modules/auth/auth.routes');
const meRoutes = require('./modules/me/me.routes');
const branchRoutes = require('./modules/branches/branches.routes');
const academicYearRoutes = require('./modules/academic-years/academicYears.routes');
const classRoutes = require('./modules/classes/classes.routes');
const studentRoutes = require('./modules/students/students.routes');
const parentRoutes = require('./modules/parents/parents.routes');
const transportRoutes = require('./modules/transport/transport.routes');

function createApp() {
  const app = express();
  app.disable('x-powered-by');

  const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  function isAllowedCorsOrigin(origin) {
    if (!origin) return true;
    return corsOrigins.some((configuredOrigin) => {
      if (configuredOrigin === '*') return true;
      if (configuredOrigin.includes('*')) {
        const escaped = configuredOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`^${escaped.replace(/\\\*/g, '.*')}$`).test(origin);
      }
      return configuredOrigin === origin;
    });
  }

  app.use(cors({
    origin(origin, callback) {
      callback(null, isAllowedCorsOrigin(origin));
    },
    credentials: true,
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', (req, res) => {
    res.json({ ok: true });
  });
  app.get('/api/health', (req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/auth', authRoutes);
  app.use('/api/me', meRoutes);
  app.use('/api/branches', branchRoutes);
  app.use('/api/academic-years', academicYearRoutes);
  app.use('/api/classes', classRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/parents', parentRoutes);
  app.use('/api/transport', transportRoutes);
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
