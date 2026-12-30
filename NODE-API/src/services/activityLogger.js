const { query } = require('../config/db');
const { ensureUsersFullNameColumn, userDisplayNameSql } = require('../utils/userHelpers');
const { safeInt } = require('../utils/helpers');

function getClientIp(req) {
  if (!req) return '127.0.0.1';
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || '127.0.0.1';
}

async function logUserActivity(
  userId,
  moduleName,
  action,
  entityName = null,
  entityId = null,
  details = null,
  userName = null,
  userRole = null,
  req = null
) {
  try {
    let resolvedName = userName;
    let resolvedRole = userRole;
    const uid = userId ? safeInt(userId, 0) : 0;

    if (uid > 0 && (!resolvedName || !resolvedRole)) {
      await ensureUsersFullNameColumn();
      const displaySql = userDisplayNameSql();
      const uRes = await query(`SELECT ${displaySql} as DisplayName, Role FROM Users WHERE Id = ?`, [uid]);
      const uRow = uRes.recordset?.[0];
      if (uRow) {
        if (!resolvedName) resolvedName = uRow.DisplayName;
        if (!resolvedRole) resolvedRole = uRow.Role;
      }
    }

    const ip = getClientIp(req);
    await query(
      `INSERT INTO UserActivityLogs (UserId, UserName, UserRole, Module, Action, EntityName, EntityId, Details, IpAddress, CreatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, GETDATE())`,
      [
        uid > 0 ? uid : null,
        resolvedName || null,
        resolvedRole || null,
        moduleName,
        action,
        entityName,
        entityId !== null && entityId !== undefined ? String(entityId) : null,
        details,
        ip
      ]
    );
    return true;
  } catch (err) {
    console.error('[ActivityLogger error]', err.message);
    return false;
  }
}

module.exports = {
  logUserActivity,
  getClientIp
};
