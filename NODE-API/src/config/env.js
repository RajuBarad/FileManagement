const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function parseServerAndInstance(rawServer) {
  const s = String(rawServer || 'localhost').trim();
  const idx = s.indexOf('\\');
  if (idx !== -1) {
    return {
      server: s.slice(0, idx),
      instanceName: s.slice(idx + 1) || undefined
    };
  }
  return { server: s, instanceName: undefined };
}

const parsed = parseServerAndInstance(process.env.DB_SERVER || 'DESKTOP-LS77LM0\\SQLEXPRESS');
const rootDir = path.resolve(__dirname, '../..');

const uploadsDir = path.resolve(rootDir, process.env.UPLOADS_DIR || '../PHP-API/uploads');
const logDir = path.resolve(rootDir, process.env.LOG_DIR || './logs');

const env = {
  port: parseInt(process.env.PORT || '889', 10),
  host: process.env.HOST || '0.0.0.0',
  apiBaseUrl: process.env.API_BASE_URL ? process.env.API_BASE_URL.replace(/\/+$/, '') : '',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  maxUploadBytes: parseInt(process.env.MAX_UPLOAD_MB || '500', 10) * 1024 * 1024,
  uploadsDir,
  libraryUploadsDir: path.join(uploadsDir, 'library'),
  versionsUploadsDir: path.join(uploadsDir, 'versions'),
  logDir,
  db: {
    server: parsed.server,
    port: process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : undefined,
    database: process.env.DB_NAME || 'FileManagerDB',
    user: process.env.DB_USER || 'sa',
    password: process.env.DB_PASSWORD || 'abcd',
    requestTimeout: parseInt(process.env.DB_REQUEST_TIMEOUT || '30000', 10),
    connectionTimeout: parseInt(process.env.DB_CONNECTION_TIMEOUT || '15000', 10),
    options: {
      instanceName: process.env.DB_INSTANCE || parsed.instanceName,
      encrypt: String(process.env.DB_ENCRYPT || 'false').toLowerCase() === 'true',
      trustServerCertificate: String(process.env.DB_TRUST_SERVER_CERTIFICATE || 'true').toLowerCase() !== 'false',
      enableArithAbort: true,
      useUTC: false
    },
    pool: {
      max: 20,
      min: 2,
      idleTimeoutMillis: 30000
    }
  }
};

// Remove undefined instanceName/port so mssql/tedious handles defaults properly
if (!env.db.port) delete env.db.port;
if (!env.db.options.instanceName) delete env.db.options.instanceName;

module.exports = env;
