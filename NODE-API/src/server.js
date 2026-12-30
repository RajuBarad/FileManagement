const express = require('express');
const cors = require('cors');
const env = require('./config/env');
const { getPool, ping, closePool, formatSqlError } = require('./config/db');
const { ensureDirSync } = require('./utils/helpers');

const authRoutes = require('./routes/auth');
const permissionsRoutes = require('./routes/permissions');
const historyRoutes = require('./routes/history');
const notificationsRoutes = require('./routes/notifications');
const libraryRoutes = require('./routes/library');
const googleCalendarRoutes = require('./routes/googleCalendar');
const tasksRoutes = require('./routes/tasks');
const filesRoutes = require('./routes/files');
const mastersRoutes = require('./routes/masters');

// Ensure required directories exist (shared uploads dir + log dir)
ensureDirSync(env.uploadsDir);
ensureDirSync(env.libraryUploadsDir);
ensureDirSync(env.versionsUploadsDir);
ensureDirSync(env.logDir);

const app = express();
app.set('trust proxy', true);

// CORS configuration matching PHP-API/IIS headers
const allowedOrigins = env.corsOrigin
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins.includes('*') ? true : allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Auth-Token',
      'X-User-Id',
      'X-Requested-With',
      'Accept',
      'Origin'
    ],
    credentials: true
  })
);
app.options('*', cors());

// Body parsers
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Health check endpoint (for reverse proxy / load balancer readiness)
app.get('/health', async (_req, res) => {
  try {
    const dbOk = await ping();
    return res.status(dbOk ? 200 : 503).json({
      status: dbOk ? 'ok' : 'degraded',
      service: 'file-management-node-api',
      dbConnected: dbOk,
      uploadsDir: env.uploadsDir,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return res.status(503).json({
      status: 'error',
      service: 'file-management-node-api',
      dbConnected: false,
      error: err.message
    });
  }
});

// Serve shared uploads statically (e.g. /uploads/library/... items)
app.use('/uploads', express.static(env.uploadsDir));

// Mount API route modules (each route is registered both with and without `.php`)
app.use('/auth', authRoutes);
app.use('/permissions', permissionsRoutes);
app.use('/history', historyRoutes);
app.use('/notifications', notificationsRoutes);
app.use('/library', libraryRoutes);
app.use('/google-calendar', googleCalendarRoutes);
app.use('/tasks', tasksRoutes);
app.use('/files', filesRoutes);
app.use('/masters', mastersRoutes);

// 404 fallback
app.use((req, res) => {
  return res.status(404).json({
    message: `Route not found: ${req.method} ${req.originalUrl}`
  });
});

// Global error handler
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error('[Unhandled Error]', err);
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid JSON request body.' });
  }
  const statusCode = err?.statusCode || 500;
  return res.status(statusCode).json({
    message: err?.message || 'Internal server error.',
    error: formatSqlError(err)
  });
});

let server;

async function start() {
  try {
    await getPool();
    console.log(`[DB] Connected to ${env.db.server} / ${env.db.database}`);
  } catch (err) {
    console.warn(`[DB] Initial connection warning: ${err.message} (will retry on first request)`);
  }

  server = app.listen(env.port, env.host, () => {
    console.log(`[NODE-API] Listening on http://${env.host}:${env.port}`);
    console.log(`[NODE-API] Shared uploads dir: ${env.uploadsDir}`);
  });
}

async function shutdown(signal) {
  console.log(`\n[NODE-API] Received ${signal}, shutting down gracefully...`);
  if (server) {
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  } else {
    await closePool();
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

if (require.main === module) {
  start();
}

module.exports = app;
