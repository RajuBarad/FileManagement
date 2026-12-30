const crypto = require('crypto');
const express = require('express');
const { query } = require('../config/db');
const {
  registerBoth,
  asyncHandler,
  formatDateTime,
  safeInt,
  isNumeric
} = require('../utils/helpers');
const { ensureUsersFullNameColumn, userDisplayNameSql, getUserDescendantIds } = require('../utils/userHelpers');
const { getHeaderUserId } = require('../middleware/auth');
const { webpushEnsureSchema, getOrCreateVapidKeys } = require('../services/webpush');
const { createNotification } = require('../services/notifications');
const { logUserActivity } = require('../services/activityLogger');

const router = express.Router();

// GET /notifications/check(.php)
registerBoth(
  router,
  'get',
  '/check',
  asyncHandler(async (req, res) => {
    const userId = req.query.userId;
    if (!userId) return res.status(400).end();

    const countRes = await query(
      'SELECT COUNT(*) as UnreadCount FROM Notifications WHERE UserId = ? AND IsRead = 0',
      [userId]
    );
    const unreadCount = safeInt(countRes.recordset?.[0]?.UnreadCount, 0);

    const latestRes = await query(
      `SELECT TOP 5 Id, Title, Message, Type, ReferenceId, CreatedAt
       FROM Notifications WHERE UserId = ? AND IsRead = 0 ORDER BY CreatedAt DESC`,
      [userId]
    );

    const notifications = (latestRes.recordset || []).map((row) => ({
      id: row.Id,
      title: row.Title,
      message: row.Message,
      type: row.Type,
      referenceId: row.ReferenceId,
      createdAt: formatDateTime(row.CreatedAt)
    }));

    return res.json({ unreadCount, notifications });
  })
);

// GET /notifications/get_notifications(.php)
registerBoth(
  router,
  'get',
  '/get_notifications',
  asyncHandler(async (req, res) => {
    const userId = req.query.userId;
    if (!userId) return res.status(400).json({ message: 'Missing userId.' });

    await webpushEnsureSchema();

    // 1. Auto-generate reminders for Applications due tomorrow
    const rem1 = await query(
      `SELECT a.Id, a.VisitorName, a.VisitingDate
       FROM Applications a
       JOIN ApplicationAssignments aa ON a.Id = aa.ApplicationId
       LEFT JOIN Followups f ON a.FollowupId = f.Id
       WHERE aa.UserId = ?
         AND (f.IsCompleted = 0 OR f.IsCompleted IS NULL)
         AND (a.IsClosed = 0 OR a.IsClosed IS NULL)
         AND DATEDIFF(day, GETDATE(), a.VisitingDate) = 1`,
      [userId]
    );
    for (const row of rem1.recordset || []) {
      const check = await query(
        "SELECT 1 as x FROM Notifications WHERE UserId = ? AND Type = 'TaskReminderTomorrow' AND ReferenceId = ?",
        [userId, row.Id]
      );
      if (!check.recordset?.length) {
        await createNotification(
          userId,
          'Task Due Tomorrow',
          `Task for visitor ${row.VisitorName} is due tomorrow.`,
          'TaskReminderTomorrow',
          row.Id
        );
      }
    }

    // 2. Auto-generate reminders for Applications due today
    const rem2 = await query(
      `SELECT a.Id, a.VisitorName, a.VisitingDate
       FROM Applications a
       JOIN ApplicationAssignments aa ON a.Id = aa.ApplicationId
       LEFT JOIN Followups f ON a.FollowupId = f.Id
       WHERE aa.UserId = ?
         AND (f.IsCompleted = 0 OR f.IsCompleted IS NULL)
         AND (a.IsClosed = 0 OR a.IsClosed IS NULL)
         AND DATEDIFF(day, GETDATE(), a.VisitingDate) = 0`,
      [userId]
    );
    for (const row of rem2.recordset || []) {
      const check = await query(
        "SELECT 1 as x FROM Notifications WHERE UserId = ? AND Type = 'TaskReminderToday' AND ReferenceId = ?",
        [userId, row.Id]
      );
      if (!check.recordset?.length) {
        await createNotification(
          userId,
          'Task Due Today',
          `URGENT: Task for visitor ${row.VisitorName} is due TODAY!`,
          'TaskReminderToday',
          row.Id
        );
      }
    }

    const notifications = [];

    const nRes = await query(
      `SELECT CAST(Id AS INT) as Id, Title, Message, Type, CAST(RelatedId AS NVARCHAR(36)) as RelatedId, ReferenceId, ActionUrl, CreatedAt
       FROM Notifications WHERE UserId = ? AND IsRead = 0`,
      [userId]
    );
    for (const row of nRes.recordset || []) {
      notifications.push({
        id: row.Id,
        title: row.Title || '',
        message: row.Message,
        type: row.Type,
        relatedId: row.RelatedId,
        referenceId: row.ReferenceId !== null && row.ReferenceId !== undefined ? safeInt(row.ReferenceId) : null,
        actionUrl: row.ActionUrl || null,
        createdAt: formatDateTime(row.CreatedAt),
        source: 'notification'
      });
    }

    const reqRes = await query(
      `SELECT R.Id, F.FileName, CAST(R.FileId AS NVARCHAR(36)) as FileId, R.RequestedAt,
              CAST(F.ParentId AS NVARCHAR(36)) as ParentId,
              CASE WHEN gs.Id IS NOT NULL THEN 1 ELSE 0 END as IsSharedWithMe
       FROM UnlockRequests R
       JOIN Files F ON R.FileId = F.Id
       LEFT JOIN GenericShares gs ON F.Id = gs.FileId AND gs.SharedWithUserId = R.RequesterUserId
       WHERE R.RequesterUserId = ? AND R.IsFulfilled = 0
         AND (R.IsNotificationDismissed = 0 OR R.IsNotificationDismissed IS NULL)`,
      [userId]
    );
    for (const row of reqRes.recordset || []) {
      notifications.push({
        id: `req_${row.Id}`,
        message: `Waiting for '${row.FileName}' to be unlocked`,
        type: 'PendingUnlockRequest',
        relatedId: row.FileId,
        parentId: row.IsSharedWithMe === 1 ? 'shared' : row.ParentId,
        createdAt: formatDateTime(row.RequestedAt),
        source: 'request'
      });
    }

    notifications.sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt.replace(' ', 'T')) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt.replace(' ', 'T')) : 0;
      return tb - ta;
    });

    return res.json(notifications);
  })
);

// POST /notifications/mark_read(.php)
registerBoth(
  router,
  'post',
  '/mark_read',
  asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (data.userId !== undefined && data.markAll) {
      await query('UPDATE Notifications SET IsRead = 1 WHERE UserId = ? AND IsRead = 0', [data.userId]);
      try {
        await query(
          'UPDATE UnlockRequests SET IsNotificationDismissed = 1 WHERE RequesterUserId = ? AND IsFulfilled = 0 AND (IsNotificationDismissed = 0 OR IsNotificationDismissed IS NULL)',
          [data.userId]
        );
      } catch (_) {
        // ignore
      }
      return res.json({ message: 'All notifications marked as read.' });
    }

    if (data.notificationId !== undefined && data.userId !== undefined) {
      const nid = data.notificationId;
      if (!isNumeric(nid)) {
        const s = String(nid);
        if (s.startsWith('req_')) {
          const reqId = s.slice(4);
          if (isNumeric(reqId)) {
            await query('UPDATE UnlockRequests SET IsNotificationDismissed = 1 WHERE Id = ? AND RequesterUserId = ?', [
              safeInt(reqId),
              data.userId
            ]);
            return res.json({ message: 'Request notification dismissed.' });
          }
        }
        return res.json({ message: 'Ignored virtual item.' });
      }

      await query('UPDATE Notifications SET IsRead = 1 WHERE Id = ? AND UserId = ?', [
        safeInt(nid),
        data.userId
      ]);
      return res.json({ message: 'Marked as read.' });
    }

    return res.status(400).json({ message: 'Incomplete data.' });
  })
);

// POST /notifications/request_unlock(.php)
registerBoth(
  router,
  'post',
  '/request_unlock',
  asyncHandler(async (req, res) => {
    const { fileId, userId } = req.body || {};
    if (!fileId || !userId) {
      return res.status(400).json({ message: 'Incomplete data.' });
    }

    const chk = await query(
      'SELECT Id FROM UnlockRequests WHERE FileId = ? AND RequesterUserId = ? AND IsFulfilled = 0',
      [fileId, userId]
    );
    if (chk.recordset?.length > 0) {
      return res.json({ message: 'Request already pending.' });
    }

    await query('INSERT INTO UnlockRequests (FileId, RequesterUserId) VALUES (?, ?)', [fileId, userId]);
    return res.json({ message: 'Notification request sent.' });
  })
);

// GET /notifications/vapid_public_key(.php)
registerBoth(
  router,
  'get',
  '/vapid_public_key',
  asyncHandler(async (_req, res) => {
    const keys = await getOrCreateVapidKeys();
    return res.json({ status: 'success', publicKey: keys.publicKey });
  })
);

// POST /notifications/subscribe(.php)
registerBoth(
  router,
  'post',
  '/subscribe',
  asyncHandler(async (req, res) => {
    await webpushEnsureSchema();
    const data = req.body || {};
    const userId = safeInt(data.userId, 0);
    const action = String(data.action || 'subscribe').trim();
    const endpoint = String(data.endpoint || '').trim();

    if (userId <= 0 || !endpoint) {
      return res.status(400).json({ message: 'Valid userId and endpoint are required.' });
    }

    const endpointHash = crypto.createHash('sha256').update(endpoint, 'utf8').digest('hex');

    if (action === 'unsubscribe') {
      await query('UPDATE PushSubscriptions SET IsActive = 0 WHERE UserId = ? AND EndpointHash = ?', [
        userId,
        endpointHash
      ]);
      return res.json({ status: 'success', message: 'Unsubscribed successfully.' });
    }

    const p256dh = String(data.keys?.p256dh || '').trim();
    const auth = String(data.keys?.auth || '').trim();
    const contentEncoding = String(data.contentEncoding || 'aes128gcm').trim() || 'aes128gcm';
    const userAgent = String(data.userAgent || req.headers['user-agent'] || '').trim().slice(0, 300);
    const deviceLabel = String(data.deviceLabel || 'Browser').trim().slice(0, 120);

    if (!p256dh || !auth) {
      return res.status(400).json({ message: 'Subscription keys (p256dh, auth) are required.' });
    }

    await query(
      `IF EXISTS (SELECT 1 FROM PushSubscriptions WHERE UserId = ? AND EndpointHash = ?)
       BEGIN
           UPDATE PushSubscriptions
           SET Endpoint = ?, P256dh = ?, Auth = ?, ContentEncoding = ?, UserAgent = ?, DeviceLabel = ?, IsActive = 1, LastError = NULL
           WHERE UserId = ? AND EndpointHash = ?
       END
       ELSE
       BEGIN
           INSERT INTO PushSubscriptions (UserId, Endpoint, EndpointHash, P256dh, Auth, ContentEncoding, UserAgent, DeviceLabel, IsActive, CreatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, GETDATE())
       END`,
      [
        userId,
        endpointHash,
        endpoint,
        p256dh,
        auth,
        contentEncoding,
        userAgent,
        deviceLabel,
        userId,
        endpointHash,
        userId,
        endpoint,
        endpointHash,
        p256dh,
        auth,
        contentEncoding,
        userAgent,
        deviceLabel
      ]
    );

    try {
      await query('UPDATE PushSubscriptions SET IsActive = 0 WHERE EndpointHash = ? AND UserId <> ?', [
        endpointHash,
        userId
      ]);
    } catch (_) {
      // ignore
    }

    return res.json({ status: 'success', message: 'Push subscription saved.' });
  })
);

// GET /notifications/subscription_stats(.php)
registerBoth(
  router,
  'get',
  '/subscription_stats',
  asyncHandler(async (req, res) => {
    await webpushEnsureSchema();
    await ensureUsersFullNameColumn();

    const requesterId = getHeaderUserId(req) || safeInt(req.query.userId, 0);
    if (requesterId <= 0) {
      return res.status(401).json({ message: 'Unauthorized.' });
    }

    const authRes = await query('SELECT Role FROM Users WHERE Id = ?', [requesterId]);
    const authRow = authRes.recordset?.[0];
    if (!authRow || String(authRow.Role || '').trim().toLowerCase() !== 'admin') {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const uRes = await query('SELECT COUNT(*) as Cnt FROM Users');
    const totalUsers = safeInt(uRes.recordset?.[0]?.Cnt, 0);

    const sRes = await query(
      'SELECT COUNT(DISTINCT UserId) as SubUsers, COUNT(*) as Devices FROM PushSubscriptions WHERE IsActive = 1'
    );
    const subscribedUsers = safeInt(sRes.recordset?.[0]?.SubUsers, 0);
    const activeDevices = safeInt(sRes.recordset?.[0]?.Devices, 0);

    const cuDisplay = userDisplayNameSql('cu');
    const rRes = await query(`
      SELECT TOP 10
        MIN(n.Id) as Id,
        n.Title,
        n.Message,
        n.Type,
        n.ActionUrl,
        ${cuDisplay} as SenderName,
        COUNT(DISTINCT n.UserId) as RecipientCount,
        MAX(n.CreatedAt) as SentAt
      FROM Notifications n
      LEFT JOIN Users cu ON n.CreatedByUserId = cu.Id
      WHERE n.Type IN ('Broadcast', 'Announcement')
      GROUP BY n.Title, n.Message, n.Type, n.ActionUrl, ${cuDisplay}, CONVERT(VARCHAR(16), n.CreatedAt, 120)
      ORDER BY MAX(n.CreatedAt) DESC
    `);

    const recentBroadcasts = (rRes.recordset || []).map((row) => ({
      id: safeInt(row.Id),
      title: row.Title,
      message: row.Message,
      type: row.Type,
      actionUrl: row.ActionUrl,
      senderName: row.SenderName || 'Admin',
      recipientCount: safeInt(row.RecipientCount),
      sentAt: formatDateTime(row.SentAt)
    }));

    return res.json({
      status: 'success',
      totalUsers,
      subscribedUsers,
      activeDevices,
      recentBroadcasts
    });
  })
);

// POST /notifications/send_broadcast(.php)
registerBoth(
  router,
  'post',
  '/send_broadcast',
  asyncHandler(async (req, res) => {
    await webpushEnsureSchema();
    const data = req.body || {};
    const requesterId = getHeaderUserId(req) || safeInt(data.senderUserId, 0);
    if (requesterId <= 0) {
      return res.status(401).json({ message: 'Unauthorized.' });
    }

    const title = String(data.title || '').trim();
    const message = String(data.message || '').trim();
    const targetMode = String(data.targetMode || 'all').trim();
    const actionUrl = String(data.actionUrl || '').trim() || '/dashboard';
    const notifType = String(data.type || '').trim() || 'Broadcast';

    if (!title || !message) {
      return res.status(400).json({ message: 'Title and message are required.' });
    }

    if (targetMode === 'self') {
      const { id, pushResult } = await createNotification(
        requesterId,
        title,
        message,
        'Test',
        null,
        null,
        actionUrl,
        requesterId,
        true
      );
      return res.json({
        status: 'success',
        message: 'Test notification sent.',
        deliveredUsers: id ? 1 : 0,
        pushSent: safeInt(pushResult?.sent, 0),
        pushFailed: safeInt(pushResult?.failed, 0),
        pushError: pushResult?.lastError || null
      });
    }

    const authRes = await query('SELECT Id, Role FROM Users WHERE Id = ?', [requesterId]);
    const authRow = authRes.recordset?.[0];
    if (!authRow || String(authRow.Role || '').trim().toLowerCase() !== 'admin') {
      return res
        .status(403)
        .json({ message: 'Access denied. Only administrators can broadcast notifications.' });
    }

    let targetUserIds = [];
    if (targetMode === 'selected') {
      if (Array.isArray(data.targetUserIds)) {
        targetUserIds = data.targetUserIds.map((u) => safeInt(u, 0)).filter((u) => u > 0);
      }
    } else if (targetMode === 'admins') {
      const uRes = await query("SELECT Id FROM Users WHERE LOWER(Role) = 'admin'");
      targetUserIds = (uRes.recordset || []).map((r) => safeInt(r.Id));
    } else if (targetMode === 'hierarchy') {
      const desc = await getUserDescendantIds(requesterId);
      targetUserIds = desc.map((d) => safeInt(d, 0)).filter((u) => u > 0);
    } else {
      const uRes = await query('SELECT Id FROM Users');
      targetUserIds = (uRes.recordset || []).map((r) => safeInt(r.Id));
    }

    targetUserIds = Array.from(new Set(targetUserIds.filter((v) => v > 0)));
    if (targetUserIds.length === 0) {
      return res.status(400).json({ message: 'No target users matched the selected audience.' });
    }

    let deliveredCount = 0;
    let totalPushSent = 0;
    let totalPushFailed = 0;
    let firstPushError = null;

    for (const uid of targetUserIds) {
      const { id, pushResult } = await createNotification(
        uid,
        title,
        message,
        notifType,
        null,
        null,
        actionUrl,
        requesterId,
        true
      );
      if (id !== null) deliveredCount++;
      if (pushResult) {
        totalPushSent += safeInt(pushResult.sent, 0);
        totalPushFailed += safeInt(pushResult.failed, 0);
        if (firstPushError === null && pushResult.lastError) {
          firstPushError = pushResult.lastError;
        }
      }
    }

    const placeholders = targetUserIds.map(() => '?').join(',');
    const devRes = await query(
      `SELECT COUNT(*) as Cnt FROM PushSubscriptions WHERE IsActive = 1 AND UserId IN (${placeholders})`,
      targetUserIds
    );
    const pushDeviceCount = safeInt(devRes.recordset?.[0]?.Cnt, 0);

    await logUserActivity(
      requesterId,
      'Notifications',
      'Send Broadcast',
      title,
      null,
      `Sent '${title}' to ${deliveredCount} user(s) (${pushDeviceCount} active push device(s), pushSent=${totalPushSent}, pushFailed=${totalPushFailed})`,
      null,
      null,
      req
    );

    return res.json({
      status: 'success',
      message: `Notification delivered to ${deliveredCount} user(s).`,
      deliveredUsers: deliveredCount,
      activePushDevices: pushDeviceCount,
      pushSent: totalPushSent,
      pushFailed: totalPushFailed,
      pushError: firstPushError
    });
  })
);

module.exports = router;
