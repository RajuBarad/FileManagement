const crypto = require('crypto');
const { query } = require('../config/db');
const { ensureUsersFullNameColumn, userDisplayNameSql } = require('../utils/userHelpers');
const { safeInt } = require('../utils/helpers');

function timingSafeEqualsStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getHeaderUserId(req) {
  const h = req.headers['x-user-id'];
  if (h !== undefined && h !== null && String(h).trim() !== '') {
    return safeInt(h, 0);
  }
  return 0;
}

function extractAuthCredentials(req) {
  let token = null;
  let userId = null;

  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string') {
    const m = authHeader.match(/Bearer\s+(\S+)/i);
    if (m) token = m[1];
  }
  if (!token && req.headers['x-auth-token']) {
    token = String(req.headers['x-auth-token']);
  }
  if (req.headers['x-user-id']) {
    userId = String(req.headers['x-user-id']);
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (!userId && body.userId !== undefined) userId = String(body.userId);
  if (!token && body.token !== undefined) token = String(body.token);

  if (!userId && req.query?.userId !== undefined) userId = String(req.query.userId);
  if (!token && req.query?.token !== undefined) token = String(req.query.token);

  return { userId, token };
}

async function requireAuthUser(req, res) {
  const { userId, token } = extractAuthCredentials(req);
  if (!userId || !token) {
    res.status(401).json({ message: 'Authentication required.' });
    return null;
  }

  await ensureUsersFullNameColumn();
  const displaySql = userDisplayNameSql();
  const result = await query(
    `SELECT Id, Username, ${displaySql} as DisplayName, Role, AuthToken FROM Users WHERE Id = ?`,
    [safeInt(userId, 0)]
  );

  const row = result.recordset?.[0];
  if (!row || !row.AuthToken || !timingSafeEqualsStr(row.AuthToken, token)) {
    res.status(401).json({ message: 'Invalid or expired session token.' });
    return null;
  }

  return {
    id: safeInt(row.Id),
    name: String(row.DisplayName || ''),
    email: String(row.Username || ''),
    role: String(row.Role || '').trim().toLowerCase()
  };
}

async function requireAdminUser(req, res) {
  const user = await requireAuthUser(req, res);
  if (!user) return null;
  if (user.role !== 'admin') {
    res.status(403).json({ message: 'Access denied. Admin privileges required.' });
    return null;
  }
  return user;
}

module.exports = {
  timingSafeEqualsStr,
  getHeaderUserId,
  extractAuthCredentials,
  requireAuthUser,
  requireAdminUser
};
