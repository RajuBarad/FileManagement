const express = require('express');
const { query } = require('../config/db');
const { registerBoth, asyncHandler, formatDateTime, safeInt } = require('../utils/helpers');
const { getHeaderUserId } = require('../middleware/auth');
const { logUserActivity } = require('../services/activityLogger');

const router = express.Router();

// GET /history/list(.php)
registerBoth(
  router,
  'get',
  '/list',
  asyncHandler(async (req, res) => {
    const requestUserId = getHeaderUserId(req);
    if (requestUserId > 0) {
      const authRes = await query('SELECT Role FROM Users WHERE Id = ?', [requestUserId]);
      const authUser = authRes.recordset?.[0];
      if (authUser && String(authUser.Role || '').toLowerCase() !== 'admin') {
        return res
          .status(403)
          .json({ status: 'error', message: 'Access denied. Only administrators can view history.' });
      }
    }

    const q = req.query;
    const userId = q.userId && q.userId !== 'all' ? safeInt(q.userId, 0) : null;
    const moduleFilter = q.module && q.module !== 'all' ? String(q.module) : null;
    const actionFilter = q.action && q.action !== 'all' ? String(q.action) : null;
    const search = q.search && String(q.search).trim() ? String(q.search).trim() : null;
    const startDate = q.startDate && String(q.startDate).trim() ? String(q.startDate).trim() : null;
    const endDate = q.endDate && String(q.endDate).trim() ? String(q.endDate).trim() : null;

    const page = Math.max(1, safeInt(q.page, 1));
    const limit = Math.max(1, Math.min(200, safeInt(q.limit, 30)));
    const offset = (page - 1) * limit;

    const where = [];
    const params = [];

    if (userId !== null && userId > 0) {
      where.push('UserId = ?');
      params.push(userId);
    }
    if (moduleFilter !== null) {
      where.push('Module = ?');
      params.push(moduleFilter);
    }
    if (actionFilter !== null) {
      where.push('Action = ?');
      params.push(actionFilter);
    }
    if (search !== null) {
      where.push('(UserName LIKE ? OR EntityName LIKE ? OR Action LIKE ? OR Details LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }
    if (startDate !== null) {
      where.push('CreatedAt >= ?');
      params.push(`${startDate} 00:00:00`);
    }
    if (endDate !== null) {
      where.push('CreatedAt <= ?');
      params.push(`${endDate} 23:59:59`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const countRes = await query(`SELECT COUNT(*) as totalCount FROM UserActivityLogs ${whereSql}`, params);
    const total = safeInt(countRes.recordset?.[0]?.totalCount, 0);

    const dataRes = await query(
      `SELECT Id, UserId, UserName, UserRole, Module, Action, EntityName, EntityId, Details, IpAddress, CreatedAt
       FROM UserActivityLogs
       ${whereSql}
       ORDER BY CreatedAt DESC, Id DESC
       OFFSET ? ROWS FETCH NEXT ? ROWS ONLY`,
      [...params, offset, limit]
    );

    const logs = (dataRes.recordset || []).map((row) => ({
      id: row.Id,
      userId: row.UserId !== null && row.UserId !== undefined ? String(row.UserId) : null,
      userName: row.UserName || 'System',
      userRole: row.UserRole || 'User',
      module: row.Module,
      action: row.Action,
      entityName: row.EntityName,
      entityId: row.EntityId,
      details: row.Details,
      ipAddress: row.IpAddress,
      createdAt: formatDateTime(row.CreatedAt)
    }));

    const statsRes = await query(`
      SELECT
        COUNT(*) as totalActivities,
        SUM(CASE WHEN CAST(CreatedAt AS DATE) = CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END) as todayCount,
        COUNT(DISTINCT UserId) as activeUserCount
      FROM UserActivityLogs
    `);
    const sRow = statsRes.recordset?.[0] || {};
    const stats = {
      totalActivities: safeInt(sRow.totalActivities, 0),
      todayCount: safeInt(sRow.todayCount, 0),
      activeUserCount: safeInt(sRow.activeUserCount, 0),
      modules: {}
    };

    const modRes = await query(
      'SELECT Module, COUNT(*) as cnt FROM UserActivityLogs GROUP BY Module ORDER BY cnt DESC'
    );
    for (const mRow of modRes.recordset || []) {
      stats.modules[mRow.Module] = safeInt(mRow.cnt, 0);
    }

    return res.json({
      status: 'success',
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      data: logs,
      stats
    });
  })
);

// POST /history/log(.php)
registerBoth(
  router,
  'post',
  '/log',
  asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.module || !data.action) {
      return res.status(400).json({ status: 'error', message: 'Module and Action are required.' });
    }

    const ok = await logUserActivity(
      data.userId ?? null,
      data.module,
      data.action,
      data.entityName ?? null,
      data.entityId ?? null,
      data.details ?? null,
      data.userName ?? null,
      data.userRole ?? null,
      req
    );

    if (ok) {
      return res.status(201).json({ status: 'success', message: 'Activity logged.' });
    }
    return res.status(500).json({ status: 'error', message: 'Failed to log activity.' });
  })
);

module.exports = router;
