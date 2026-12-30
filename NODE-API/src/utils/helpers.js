const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const env = require('../config/env');

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Formats Date or date string as 'YYYY-MM-DD HH:mm:ss' using local components
 * (matches PHP sqlsrv DateTime->format('Y-m-d H:i:s') when useUTC is false).
 */
function formatDateTime(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return (
      `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())} ` +
      `${pad2(value.getHours())}:${pad2(value.getMinutes())}:${pad2(value.getSeconds())}`
    );
  }
  const str = String(value).trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(str)) {
    return str.slice(0, 19);
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return str;
  return formatDateTime(parsed);
}

/**
 * Formats Date or date string as 'YYYY-MM-DD'.
 */
function formatDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
  }
  const str = String(value).trim();
  if (!str) return null;
  const m = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return formatDate(parsed);
}

/**
 * Verifies a plaintext password against either PHP bcrypt ($2y$) or Node bcrypt ($2a$/$2b$).
 */
async function verifyPassword(plainPassword, storedHash) {
  if (!plainPassword || !storedHash) return false;
  let normalized = String(storedHash);
  if (normalized.startsWith('$2y$')) {
    normalized = '$2a$' + normalized.slice(4);
  }
  return bcrypt.compare(String(plainPassword), normalized);
}

/**
 * Generates a bcrypt hash compatible with both Node bcryptjs and PHP password_verify().
 */
async function hashPassword(plainPassword) {
  return bcrypt.hash(String(plainPassword), 10);
}

/**
 * Safely resolves a FilePath stored in SQL Server against the shared UPLOADS_DIR.
 * Supports PHP-stored paths like:
 *   - "../uploads/1234_file.pdf"
 *   - "../uploads/versions/abc_v1_file.pdf"
 *   - "uploads/library/1234_doc.pdf"
 *   - absolute paths inside uploadsDir
 */
function resolveUploadPath(dbFilePath) {
  if (!dbFilePath) return null;
  const raw = String(dbFilePath).trim();
  if (!raw) return null;

  const baseDir = path.resolve(env.uploadsDir);
  const slashNorm = raw.replace(/\\/g, '/');

  let candidate;
  if (path.isAbsolute(raw)) {
    candidate = path.resolve(raw);
  } else {
    const cleaned = slashNorm.replace(/^\.?\//, '');
    const match = cleaned.match(/^(?:\.\.\/)*uploads\/(.+)$/i);
    if (match) {
      candidate = path.resolve(baseDir, match[1]);
    } else if (cleaned.includes('..')) {
      return null;
    } else {
      candidate = path.resolve(baseDir, cleaned);
    }
  }

  // Prevent directory traversal outside configured uploadsDir
  const rel = path.relative(baseDir, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return candidate;
}

function ensureDirSync(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function sanitizeFileName(name) {
  return path.basename(String(name || 'file')).replace(/[^a-zA-Z0-9_.\-]/g, '_');
}

function apiBaseUrl(req) {
  if (env.apiBaseUrl) return env.apiBaseUrl;
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = (req.headers['x-forwarded-host'] || req.get('host') || `localhost:${env.port}`).split(',')[0].trim();
  return `${proto}://${host}`;
}

/**
 * Registers both `/route.php` and `/route` on an Express Router for seamless
 * PHP-API drop-in compatibility.
 */
function registerBoth(router, method, routePath, ...handlers) {
  const m = method.toLowerCase();
  const clean = routePath.replace(/\.php$/i, '');
  const withExt = `${clean}.php`;
  router[m](withExt, ...handlers);
  router[m](clean, ...handlers);
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function safeInt(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function safeFloat(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
}

function isNumeric(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return false;
  return !Number.isNaN(Number(value)) && Number.isFinite(Number(value));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidHttpUrl(url) {
  return /^https?:\/\//i.test(String(url || '').trim());
}

function normalizeNullableInt(val) {
  if (val === null || val === undefined || val === '' || val === 'null') return null;
  const n = parseInt(val, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeNullableGuid(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || s.toLowerCase() === 'null') return null;
  return s;
}

function parseJsonSafe(raw, fallback = null) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

module.exports = {
  formatDateTime,
  formatDate,
  verifyPassword,
  hashPassword,
  resolveUploadPath,
  ensureDirSync,
  sanitizeFileName,
  apiBaseUrl,
  registerBoth,
  asyncHandler,
  safeInt,
  safeFloat,
  isNumeric,
  escapeHtml,
  isValidHttpUrl,
  normalizeNullableInt,
  normalizeNullableGuid,
  parseJsonSafe
};
