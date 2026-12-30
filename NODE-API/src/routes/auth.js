const crypto = require('crypto');
const express = require('express');
const { query, formatSqlError, isConstraintViolation } = require('../config/db');
const {
  registerBoth,
  asyncHandler,
  verifyPassword,
  hashPassword,
  safeInt
} = require('../utils/helpers');
const {
  ensureUsersFullNameColumn,
  userDisplayNameSql,
  normalizeParentUserId
} = require('../utils/userHelpers');
const { extractAuthCredentials, timingSafeEqualsStr } = require('../middleware/auth');
const { logUserActivity } = require('../services/activityLogger');

const router = express.Router();

// POST /auth/login(.php)
registerBoth(
  router,
  'post',
  '/login',
  asyncHandler(async (req, res) => {
    await ensureUsersFullNameColumn();
    const { username, password } = req.body || {};
    if (username === undefined || password === undefined) {
      return res.status(400).json({ message: 'Incomplete data.' });
    }

    const displaySql = userDisplayNameSql();
    const result = await query(
      `SELECT Id, Username, ${displaySql} as DisplayName, Password, Role, CAST(ParentUserId AS NVARCHAR(36)) as ParentUserId
       FROM Users WHERE Username = ?`,
      [username]
    );

    const row = result.recordset?.[0];
    if (!row) {
      return res.status(401).json({ message: 'User not found.' });
    }

    const valid = await verifyPassword(password, row.Password);
    if (!valid) {
      return res.status(401).json({ message: 'Incorrect password.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    await query('UPDATE Users SET AuthToken = ? WHERE Id = ?', [token, row.Id]);

    await logUserActivity(
      row.Id,
      'Auth',
      'Login',
      'User Login',
      row.Id,
      `User '${row.DisplayName}' (${row.Username}) logged in successfully`,
      row.DisplayName,
      row.Role,
      req
    );

    return res.status(200).json({
      Id: row.Id,
      Name: row.DisplayName,
      Username: row.Username,
      Role: row.Role,
      ParentUserId: normalizeParentUserId(row.ParentUserId),
      Token: token
    });
  })
);

// POST /auth/register(.php)
registerBoth(
  router,
  'post',
  '/register',
  asyncHandler(async (req, res) => {
    await ensureUsersFullNameColumn();
    const data = req.body || {};
    let fullName = data.name !== undefined ? String(data.name).trim() : '';
    let username = data.email !== undefined ? String(data.email).trim() : '';
    if (!username && fullName) username = fullName;
    if (!fullName && username) fullName = username;

    if (!username || !fullName || !data.password || data.role === undefined) {
      return res.status(400).json({ message: 'Incomplete data.' });
    }

    const hashed = await hashPassword(data.password);
    const role = data.role;
    const parentUserId =
      data.parentUserId !== undefined &&
      data.parentUserId !== null &&
      String(data.parentUserId).trim() !== '' &&
      String(data.parentUserId).trim().toLowerCase() !== 'null'
        ? String(data.parentUserId).trim()
        : null;

    const dup = await query('SELECT Id FROM Users WHERE Username = ?', [username]);
    if (dup.recordset?.length > 0) {
      return res.status(400).json({ message: 'User with this Email / Username already exists.' });
    }

    await query(
      'INSERT INTO Users (Username, FullName, Password, Role, ParentUserId) VALUES (?, ?, ?, ?, ?)',
      [username, fullName, hashed, role, parentUserId]
    );

    await logUserActivity(
      null,
      'Users',
      'Create User',
      fullName,
      null,
      `Created new user '${fullName}' (${username}) with role '${role}'`,
      null,
      null,
      req
    );

    return res.status(201).json({ message: 'User created successfully.' });
  })
);

// GET /auth/users(.php)
registerBoth(
  router,
  'get',
  '/users',
  asyncHandler(async (_req, res) => {
    await ensureUsersFullNameColumn();
    const uDisplay = userDisplayNameSql('u');
    const puDisplay = userDisplayNameSql('pu');
    const result = await query(
      `SELECT u.Id, u.Username, ${uDisplay} as DisplayName, u.Role,
              CAST(u.ParentUserId AS NVARCHAR(36)) as ParentUserId, ${puDisplay} as ParentName
       FROM Users u
       LEFT JOIN Users pu ON CAST(u.ParentUserId AS NVARCHAR(36)) = CAST(pu.Id AS NVARCHAR(36))`
    );

    const users = (result.recordset || []).map((row) => ({
      id: String(row.Id),
      name: row.DisplayName,
      email: row.Username,
      role: row.Role,
      parentUserId: normalizeParentUserId(row.ParentUserId),
      parentName: row.ParentName || null
    }));

    return res.json(users);
  })
);

// GET/POST /auth/validate_session(.php)
const validateSessionHandler = asyncHandler(async (req, res) => {
  await ensureUsersFullNameColumn();
  const { userId, token } = extractAuthCredentials(req);
  if (!userId || !token) {
    return res.status(401).json({ valid: false, message: 'Missing user ID or token.' });
  }

  const displaySql = userDisplayNameSql();
  const result = await query(
    `SELECT Id, Username, ${displaySql} as DisplayName, Role, CAST(ParentUserId AS NVARCHAR(36)) as ParentUserId, AuthToken
     FROM Users WHERE Id = ?`,
    [safeInt(userId, 0)]
  );
  const row = result.recordset?.[0];
  if (!row) {
    return res.status(401).json({ valid: false, message: 'User not found.' });
  }

  if (row.AuthToken && timingSafeEqualsStr(row.AuthToken, token)) {
    return res.status(200).json({
      valid: true,
      user: {
        id: String(row.Id),
        name: row.DisplayName,
        email: row.Username,
        role: row.Role,
        parentUserId: normalizeParentUserId(row.ParentUserId)
      }
    });
  }

  return res.status(401).json({
    valid: false,
    message: 'Session invalidated. Your password may have been changed. Please log in again.'
  });
});
registerBoth(router, 'get', '/validate_session', validateSessionHandler);
registerBoth(router, 'post', '/validate_session', validateSessionHandler);

// POST/PUT /auth/update_user(.php)
const updateUserHandler = asyncHandler(async (req, res) => {
  await ensureUsersFullNameColumn();
  const data = req.body || {};
  if (data.id === undefined || data.id === null || data.id === '') {
    return res.status(400).json({ message: 'Missing User ID.' });
  }

  const id = data.id;
  const fullName =
    Object.prototype.hasOwnProperty.call(data, 'name') && String(data.name || '').trim() !== ''
      ? String(data.name).trim()
      : null;
  const username =
    Object.prototype.hasOwnProperty.call(data, 'email') && String(data.email || '').trim() !== ''
      ? String(data.email).trim()
      : null;
  const role = data.role || null;
  const password = data.password ? String(data.password) : null;
  const hasParent = Object.prototype.hasOwnProperty.call(data, 'parentUserId');
  let parentUserId =
    hasParent &&
    data.parentUserId !== null &&
    data.parentUserId !== undefined &&
    String(data.parentUserId).trim() !== '' &&
    String(data.parentUserId).trim().toLowerCase() !== 'null'
      ? String(data.parentUserId).trim()
      : null;

  if (parentUserId !== null && parentUserId === String(id)) {
    parentUserId = null;
  }

  if (!fullName && !username && !role && !password && !hasParent) {
    return res.status(400).json({ message: 'No data to update.' });
  }

  if (username !== null) {
    const dup = await query('SELECT Id FROM Users WHERE Username = ? AND Id != ?', [username, id]);
    if (dup.recordset?.length > 0) {
      return res.status(400).json({ message: 'Email / Username already exists.' });
    }
  }

  const updates = [];
  const params = [];
  if (fullName !== null) {
    updates.push('FullName = ?');
    params.push(fullName);
  }
  if (username !== null) {
    updates.push('Username = ?');
    params.push(username);
  }
  if (role) {
    updates.push('Role = ?');
    params.push(role);
  }
  if (password) {
    updates.push('Password = ?');
    params.push(await hashPassword(password));
    updates.push('AuthToken = NULL');
  }
  if (hasParent) {
    updates.push('ParentUserId = ?');
    params.push(parentUserId);
  }

  params.push(id);
  await query(`UPDATE Users SET ${updates.join(', ')} WHERE Id = ?`, params);

  return res.status(200).json({ message: 'User updated successfully.' });
});
registerBoth(router, 'post', '/update_user', updateUserHandler);
registerBoth(router, 'put', '/update_user', updateUserHandler);

// POST/DELETE /auth/delete_user(.php)
const deleteUserHandler = asyncHandler(async (req, res) => {
  const data = req.body || {};
  const id = data.id !== undefined ? data.id : req.query.id;
  if (id === undefined || id === null || id === '') {
    return res.status(400).json({ message: 'Missing User ID.' });
  }

  await query('DELETE FROM GenericShares WHERE SharedWithUserId = ?', [id]);

  try {
    await query('DELETE FROM Users WHERE Id = ?', [id]);
    return res.status(200).json({ message: 'User deleted successfully.' });
  } catch (err) {
    if (isConstraintViolation(err)) {
      return res
        .status(409)
        .json({ message: 'Cannot delete user. They own files or have dependencies.' });
    }
    return res.status(409).json({ error: formatSqlError(err) });
  }
});
registerBoth(router, 'post', '/delete_user', deleteUserHandler);
registerBoth(router, 'delete', '/delete_user', deleteUserHandler);

// POST /auth/change_password(.php)
registerBoth(
  router,
  'post',
  '/change_password',
  asyncHandler(async (req, res) => {
    const { userId, currentPassword, newPassword } = req.body || {};
    if (userId === undefined || currentPassword === undefined || newPassword === undefined) {
      return res.status(400).json({ message: 'Missing required fields.' });
    }
    if (!userId || !currentPassword || !newPassword) {
      return res.status(400).json({ message: 'All fields are required.' });
    }
    if (String(newPassword).length < 4) {
      return res.status(400).json({ message: 'New password must be at least 4 characters long.' });
    }

    const result = await query('SELECT Id, Password FROM Users WHERE Id = ?', [userId]);
    const row = result.recordset?.[0];
    if (!row) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const ok = await verifyPassword(currentPassword, row.Password);
    if (!ok) {
      return res.status(401).json({ message: 'Current password is incorrect.' });
    }

    const newHash = await hashPassword(newPassword);
    await query('UPDATE Users SET Password = ?, AuthToken = NULL WHERE Id = ?', [newHash, userId]);

    return res.status(200).json({
      success: true,
      message: 'Password changed successfully. All active sessions have been invalidated.'
    });
  })
);

module.exports = router;
