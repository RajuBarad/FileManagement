const path = require('path');
const express = require('express');
const { query } = require('../config/db');
const {
  registerBoth,
  asyncHandler,
  formatDateTime,
  apiBaseUrl,
  safeInt,
  isNumeric,
  normalizeNullableGuid
} = require('../utils/helpers');
const {
  ensureUsersFullNameColumn,
  userDisplayNameSql,
  normalizeParentUserId,
  buildUserHierarchyTree,
  getUserDescendantIds
} = require('../utils/userHelpers');
const { getHeaderUserId } = require('../middleware/auth');
const { sendTaskAssignment } = require('../services/mailer');
const { createNotification } = require('../services/notifications');
const { logUserActivity } = require('../services/activityLogger');
const {
  gcalEnsureSchema,
  gcalGetCompletedSectionIds,
  gcalIsCompletedStatusValue,
  gcalSyncTask,
  gcalDeleteTaskEvents
} = require('../services/googleCalendar');

const router = express.Router();

// GET /tasks/list(.php)
registerBoth(
  router,
  'get',
  '/list',
  asyncHandler(async (req, res) => {
    if (req.query.userId === undefined) {
      return res.status(400).json({ message: 'Missing userId.' });
    }

    await ensureUsersFullNameColumn();
    await gcalEnsureSchema();

    const userId = String(req.query.userId).trim();
    const showArchived = String(req.query.showArchived || '') === 'true';
    const targetUserId = String(req.query.targetUserId || '').trim();

    let effectiveUserId = userId;
    if (targetUserId && targetUserId !== userId) {
      const descendants = await getUserDescendantIds(userId);
      if (!descendants.includes(targetUserId)) {
        return res
          .status(403)
          .json({ message: 'Access denied. Selected user is not under your hierarchy.' });
      }
      effectiveUserId = targetUserId;
    }

    const archiveClause = showArchived
      ? ''
      : " AND NOT (t.Status IN ('Done', 'Completed') AND t.CompletedAt IS NOT NULL AND t.CompletedAt < DATEADD(day, -15, GETDATE()))";

    const auDisplay = userDisplayNameSql('au');
    const cuDisplay = userDisplayNameSql('cu');

    const result = await query(
      `SELECT CAST(t.Id AS NVARCHAR(36)) as Id, t.Title, t.Description, t.Status, t.Priority,
              t.DueDate, t.CreatedAt, t.CompletedAt, t.UpdatedAt,
              CAST(t.ParentTaskId AS NVARCHAR(36)) as ParentTaskId,
              CAST(ta.UserId AS NVARCHAR(20)) as AssigneeId, ${auDisplay} as AssigneeName,
              CAST(t.CreatedByUserId AS NVARCHAR(20)) as CreatedByUserId, ${cuDisplay} as CreatedByName,
              tce.SyncStatus as CalendarSyncStatus, tce.HtmlLink as CalendarHtmlLink, tce.LastError as CalendarLastError,
              (SELECT COUNT(*) FROM Tasks st WHERE st.ParentTaskId = t.Id) as SubTasksCount,
              (SELECT COUNT(*) FROM Tasks st WHERE st.ParentTaskId = t.Id AND st.Status IN ('Done', 'Completed')) as CompletedSubTasksCount,
              (SELECT COUNT(*) FROM Tasks st WHERE st.ParentTaskId = t.Id AND st.Status = 'In Progress') as InProgressSubTasksCount
       FROM Tasks t
       LEFT JOIN TaskAssignments ta ON t.Id = ta.TaskId
       LEFT JOIN Users au ON ta.UserId = au.Id
       JOIN Users cu ON t.CreatedByUserId = cu.Id
       LEFT JOIN TaskCalendarEvents tce ON t.Id = tce.TaskId AND tce.UserId = ?
       WHERE (t.CreatedByUserId = ? OR EXISTS (SELECT 1 FROM TaskAssignments check_ta WHERE check_ta.TaskId = t.Id AND check_ta.UserId = ?))
         AND NOT EXISTS (SELECT 1 FROM Tasks pt WHERE pt.Id = t.ParentTaskId AND pt.Status IN ('Done', 'Completed'))
         ${archiveClause}
       ORDER BY t.CreatedAt DESC`,
      [safeInt(userId, 0), effectiveUserId, effectiveUserId]
    );

    const tasksMap = new Map();
    for (const row of result.recordset || []) {
      const taskId = row.Id;
      if (!tasksMap.has(taskId)) {
        const subCount = safeInt(row.SubTasksCount, 0);
        const completedSubCount = safeInt(row.CompletedSubTasksCount, 0);
        const inProgressSubCount = safeInt(row.InProgressSubTasksCount, 0);
        tasksMap.set(taskId, {
          id: taskId,
          title: row.Title,
          description: row.Description,
          status: row.Status,
          priority: row.Priority,
          dueDate: formatDateTime(row.DueDate),
          createdAt: formatDateTime(row.CreatedAt),
          updatedAt: formatDateTime(row.UpdatedAt),
          completedAt: formatDateTime(row.CompletedAt),
          parentTaskId: row.ParentTaskId,
          subTasksCount: subCount,
          completedSubTasksCount: completedSubCount,
          inProgressSubTasksCount: inProgressSubCount,
          progressPercentage: subCount > 0 ? Math.round((completedSubCount / subCount) * 100) : 0,
          assignees: [],
          createdByUserId: row.CreatedByUserId,
          createdByName: row.CreatedByName,
          calendarSyncStatus: row.CalendarSyncStatus || null,
          calendarHtmlLink: row.CalendarHtmlLink || null,
          calendarLastError: row.CalendarLastError || null
        });
      }
      if (row.AssigneeId) {
        tasksMap.get(taskId).assignees.push({
          id: row.AssigneeId,
          name: row.AssigneeName
        });
      }
    }

    const parentTaskIds = [];
    for (const [tid, tdata] of tasksMap.entries()) {
      if (tdata.subTasksCount > 0) parentTaskIds.push(tid);
    }

    if (parentTaskIds.length > 0) {
      const inClause = parentTaskIds.map(() => '?').join(',');
      const uDisplay = userDisplayNameSql('u');
      const subRes = await query(
        `SELECT CAST(st.Id AS NVARCHAR(36)) as Id, st.Title, st.Status, st.Priority,
                CAST(st.ParentTaskId AS NVARCHAR(36)) as ParentTaskId,
                ${uDisplay} as AssigneeName
         FROM Tasks st
         LEFT JOIN TaskAssignments ta ON st.Id = ta.TaskId
         LEFT JOIN Users u ON ta.UserId = u.Id
         WHERE st.ParentTaskId IN (${inClause})
         ORDER BY st.CreatedAt ASC`,
        parentTaskIds
      );
      const subMap = new Map();
      for (const sRow of subRes.recordset || []) {
        const pId = sRow.ParentTaskId;
        const stId = sRow.Id;
        if (!subMap.has(pId)) subMap.set(pId, new Map());
        const inner = subMap.get(pId);
        if (!inner.has(stId)) {
          inner.set(stId, {
            id: stId,
            title: sRow.Title,
            status: sRow.Status,
            priority: sRow.Priority,
            assigneeName: sRow.AssigneeName
          });
        } else if (sRow.AssigneeName && !inner.get(stId).assigneeName) {
          inner.get(stId).assigneeName = sRow.AssigneeName;
        }
      }
      for (const [pId, inner] of subMap.entries()) {
        if (tasksMap.has(pId)) {
          tasksMap.get(pId).subTasks = Array.from(inner.values());
        }
      }
    }

    return res.json(Array.from(tasksMap.values()));
  })
);

// POST /tasks/create(.php)
registerBoth(
  router,
  'post',
  '/create',
  asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (data.title === undefined || data.createdByUserId === undefined) {
      return res.status(400).json({ message: 'Incomplete data.' });
    }

    const title = data.title;
    const description = data.description ?? '';
    const priority = data.priority ?? 'Medium';
    const dueDate = data.dueDate || null;
    const createdByUserId = data.createdByUserId;

    const assignedToUserIds = Array.isArray(data.assignedToUserIds)
      ? [...data.assignedToUserIds]
      : [];
    if (
      data.assignedToUserId !== undefined &&
      data.assignedToUserId !== null &&
      !assignedToUserIds.some((id) => String(id) === String(data.assignedToUserId))
    ) {
      assignedToUserIds.push(data.assignedToUserId);
    }
    const primaryAssignee = assignedToUserIds.length > 0 ? assignedToUserIds[0] : null;
    const status = data.status ?? 'Pending';
    const parentTaskId = normalizeNullableGuid(data.parentTaskId);

    const insRes = await query(
      `INSERT INTO Tasks (Title, Description, Status, Priority, DueDate, CreatedByUserId, AssignedToUserId, ParentTaskId)
       OUTPUT CAST(INSERTED.Id AS NVARCHAR(36)) as Id
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [title, description, status, priority, dueDate, createdByUserId, primaryAssignee, parentTaskId]
    );
    const taskId = insRes.recordset?.[0]?.Id;

    const cRes = await query('SELECT Username FROM Users WHERE Id = ?', [createdByUserId]);
    const creatorName = cRes.recordset?.[0]?.Username || 'Unknown';

    for (const assigneeId of assignedToUserIds) {
      await query('INSERT INTO TaskAssignments (TaskId, UserId) VALUES (?, ?)', [taskId, assigneeId]);
      const uRes = await query('SELECT Username FROM Users WHERE Id = ?', [assigneeId]);
      const toEmail = uRes.recordset?.[0]?.Username;
      if (toEmail) {
        sendTaskAssignment(toEmail, title, creatorName, taskId);
        await createNotification(
          assigneeId,
          'New Task Assigned',
          `You have been assigned to task: ${title}`,
          'TaskAssignment',
          taskId
        );
      }
    }

    await gcalSyncTask(taskId);
    await logUserActivity(
      createdByUserId,
      'Tasks',
      'Create Task',
      title,
      taskId,
      `Created task '${title}' (Priority: ${priority}, Status: ${status})`,
      null,
      null,
      req
    );

    return res.status(201).json({ message: 'Task created successfully.', id: taskId });
  })
);

// POST/PUT /tasks/update(.php)
const updateTaskHandler = asyncHandler(async (req, res) => {
  const data = req.body || {};
  if (data.id === undefined || data.title === undefined) {
    return res.status(400).json({ message: 'Incomplete data.' });
  }

  const id = data.id;
  const title = data.title;
  const description = data.description ?? '';
  const status = data.status ?? 'Pending';
  const priority = data.priority ?? 'Medium';
  const dueDate = data.dueDate || null;

  const assignedToUserIds = Array.isArray(data.assignedToUserIds)
    ? [...data.assignedToUserIds]
    : [];
  if (
    data.assignedToUserId !== undefined &&
    data.assignedToUserId !== null &&
    !assignedToUserIds.some((uid) => String(uid) === String(data.assignedToUserId))
  ) {
    assignedToUserIds.push(data.assignedToUserId);
  }
  const primaryAssignee = assignedToUserIds.length > 0 ? assignedToUserIds[0] : null;

  const completedIds = await gcalGetCompletedSectionIds();
  let completedAtClause = '';
  if (data.status !== undefined) {
    completedAtClause = gcalIsCompletedStatusValue(data.status, completedIds)
      ? ', CompletedAt = GETDATE()'
      : ', CompletedAt = NULL';
  }

  await query(
    `UPDATE Tasks
     SET Title = ?, Description = ?, Status = ?, Priority = ?, DueDate = ?, AssignedToUserId = ?, UpdatedAt = GETDATE() ${completedAtClause}
     WHERE Id = ?`,
    [title, description, status, priority, dueDate, primaryAssignee, id]
  );

  const eRes = await query('SELECT UserId FROM TaskAssignments WHERE TaskId = ?', [id]);
  const existingIds = new Set((eRes.recordset || []).map((r) => String(r.UserId)));

  await query('DELETE FROM TaskAssignments WHERE TaskId = ?', [id]);

  for (const userId of assignedToUserIds) {
    await query('INSERT INTO TaskAssignments (TaskId, UserId) VALUES (?, ?)', [id, userId]);
    if (!existingIds.has(String(userId))) {
      const uRes = await query('SELECT Username FROM Users WHERE Id = ?', [userId]);
      const toEmail = uRes.recordset?.[0]?.Username;
      if (toEmail) {
        sendTaskAssignment(toEmail, title, 'Task Manager', id);
      }
      await createNotification(
        userId,
        'New Task Assigned',
        `You have been assigned to task: ${title}`,
        'TaskAssignment',
        id
      );
    }
  }

  await gcalSyncTask(id);
  return res.status(200).json({ message: 'Task updated successfully.' });
});
registerBoth(router, 'post', '/update', updateTaskHandler);
registerBoth(router, 'put', '/update', updateTaskHandler);

// POST/PUT /tasks/update_status(.php)
const updateStatusHandler = asyncHandler(async (req, res) => {
  const data = req.body || {};
  if (data.taskId === undefined || data.status === undefined) {
    return res.status(400).json({ message: 'Incomplete data. taskId and status are required.' });
  }

  const taskId = data.taskId;
  const status = data.status;

  const completedIds = await gcalGetCompletedSectionIds();
  const completedAtClause = gcalIsCompletedStatusValue(status, completedIds)
    ? ', CompletedAt = GETDATE()'
    : ', CompletedAt = NULL';

  await query(`UPDATE Tasks SET Status = ?, UpdatedAt = GETDATE() ${completedAtClause} WHERE Id = ?`, [
    status,
    taskId
  ]);

  let subTitle = null;
  const ptRes = await query(
    `SELECT CAST(t.ParentTaskId AS NVARCHAR(36)) as ParentTaskId, t.Title as SubTaskTitle,
            pt.Title as ParentTitle, pt.CreatedByUserId as ParentCreatorId
     FROM Tasks t
     LEFT JOIN Tasks pt ON t.ParentTaskId = pt.Id
     WHERE t.Id = ?`,
    [taskId]
  );
  const ptRow = ptRes.recordset?.[0];
  if (ptRow) {
    subTitle = ptRow.SubTaskTitle;
    if (ptRow.ParentTaskId) {
      const parentTaskId = ptRow.ParentTaskId;
      const parentTitle = ptRow.ParentTitle;
      const parentCreatorId = ptRow.ParentCreatorId;
      const notifMsg = `Sub-task "${subTitle}" under "${parentTitle}" status changed to ${status}.`;

      if (parentCreatorId) {
        await createNotification(
          parentCreatorId,
          'Sub-task Progress Updated',
          notifMsg,
          'Task',
          parentTaskId
        );
      }

      const paRes = await query('SELECT UserId FROM TaskAssignments WHERE TaskId = ?', [parentTaskId]);
      for (const paRow of paRes.recordset || []) {
        if (String(paRow.UserId) !== String(parentCreatorId)) {
          await createNotification(
            paRow.UserId,
            'Sub-task Progress Updated',
            notifMsg,
            'Task',
            parentTaskId
          );
        }
      }
    }
  }

  await gcalSyncTask(taskId);
  await logUserActivity(
    data.userId ?? null,
    'Tasks',
    'Update Task Status',
    subTitle || `Task #${taskId}`,
    taskId,
    `Changed task status to '${status}'`,
    null,
    null,
    req
  );

  return res.status(200).json({ message: 'Task status updated successfully.' });
});
registerBoth(router, 'post', '/update_status', updateStatusHandler);
registerBoth(router, 'put', '/update_status', updateStatusHandler);

// GET/DELETE /tasks/delete(.php)
const deleteTaskHandler = asyncHandler(async (req, res) => {
  const id = req.query.id ?? req.body?.id;
  if (!id) return res.status(400).json({ message: 'Missing id.' });

  await gcalDeleteTaskEvents(id);
  await query('DELETE FROM Tasks WHERE Id = ?', [id]);
  return res.status(200).json({ message: 'Task deleted successfully.' });
});
registerBoth(router, 'get', '/delete', deleteTaskHandler);
registerBoth(router, 'delete', '/delete', deleteTaskHandler);
registerBoth(router, 'post', '/delete', deleteTaskHandler);

// GET /tasks/sections(.php)
registerBoth(
  router,
  'get',
  '/sections',
  asyncHandler(async (_req, res) => {
    const result = await query(
      `SELECT Id as id, Name as name, Color as color, IsCustom as isCustom,
              IsCompletedSection as isCompletedSection, SortOrder as sortOrder
       FROM BoardSections ORDER BY SortOrder ASC`
    );
    const sections = (result.recordset || []).map((row) => ({
      id: row.id,
      name: row.name,
      color: row.color,
      isCustom: Boolean(row.isCustom),
      isCompletedSection: Boolean(row.isCompletedSection),
      sortOrder: safeInt(row.sortOrder, 0)
    }));
    return res.json(sections);
  })
);

// POST /tasks/sections(.php)
registerBoth(
  router,
  'post',
  '/sections',
  asyncHandler(async (req, res) => {
    const data = req.body;
    if (!Array.isArray(data)) {
      return res.status(400).json({ message: 'Invalid sections array.' });
    }

    const sentIds = [];
    let sort = 1;
    for (const sec of data) {
      const id = String(sec?.id || '').trim();
      const name = String(sec?.name || '').trim();
      const color = String(sec?.color || 'indigo').trim();
      const isCustom = sec?.isCustom ? 1 : 0;
      const isCompletedSection = sec?.isCompletedSection ? 1 : 0;
      if (!id || !name) continue;

      sentIds.push(id);
      const chk = await query('SELECT Id FROM BoardSections WHERE Id = ?', [id]);
      if (chk.recordset?.length > 0) {
        await query(
          'UPDATE BoardSections SET Name = ?, Color = ?, IsCustom = ?, IsCompletedSection = ?, SortOrder = ? WHERE Id = ?',
          [name, color, isCustom, isCompletedSection, sort, id]
        );
      } else {
        await query(
          'INSERT INTO BoardSections (Id, Name, Color, IsCustom, IsCompletedSection, SortOrder) VALUES (?, ?, ?, ?, ?, ?)',
          [id, name, color, isCustom, isCompletedSection, sort]
        );
      }
      sort++;
    }

    if (sentIds.length > 0) {
      const inClause = sentIds.map(() => '?').join(',');
      await query(`DELETE FROM BoardSections WHERE IsCustom = 1 AND Id NOT IN (${inClause})`, sentIds);
    }

    return res.json({ message: 'Board sections updated successfully.' });
  })
);

async function ensureOverdueSettingsSchema() {
  try {
    await query(`
      IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[AppSettings]') AND type in (N'U'))
      BEGIN
          CREATE TABLE AppSettings (
              Id INT IDENTITY(1,1) PRIMARY KEY,
              SettingKey NVARCHAR(100) NOT NULL UNIQUE,
              SettingValue NVARCHAR(MAX) NOT NULL,
              UpdatedAt DATETIME DEFAULT GETDATE()
          );
      END
    `);
    await query(`
      IF NOT EXISTS (SELECT 1 FROM AppSettings WHERE SettingKey = 'task_overdue_alert_days')
      BEGIN
          INSERT INTO AppSettings (SettingKey, SettingValue, UpdatedAt) VALUES ('task_overdue_alert_days', '7', GETDATE());
      END
    `);
  } catch (_) {
    // ignore
  }
}

// GET /tasks/overdue_config(.php)
registerBoth(
  router,
  'get',
  '/overdue_config',
  asyncHandler(async (_req, res) => {
    await ensureOverdueSettingsSchema();
    let days = 7;
    const r = await query("SELECT SettingValue FROM AppSettings WHERE SettingKey = 'task_overdue_alert_days'");
    if (r.recordset?.[0]) {
      const v = safeInt(r.recordset[0].SettingValue, 7);
      if (v >= 0 && v <= 365) days = v;
    }
    return res.json({ status: 'success', overdueAlertDays: days });
  })
);

// POST /tasks/overdue_config(.php)
registerBoth(
  router,
  'post',
  '/overdue_config',
  asyncHandler(async (req, res) => {
    await ensureOverdueSettingsSchema();
    const data = req.body || {};
    const requesterId = getHeaderUserId(req) || safeInt(data.userId, 0);
    if (requesterId <= 0) {
      return res.status(401).json({ message: 'Unauthorized.' });
    }

    const authRes = await query('SELECT Role FROM Users WHERE Id = ?', [requesterId]);
    const authRow = authRes.recordset?.[0];
    if (!authRow || String(authRow.Role || '').trim().toLowerCase() !== 'admin') {
      return res
        .status(403)
        .json({ message: 'Access denied. Only administrators can update this setting.' });
    }

    if (!isNumeric(data.overdueAlertDays)) {
      return res.status(400).json({ message: 'Valid overdueAlertDays number is required.' });
    }

    const days = safeInt(data.overdueAlertDays, -1);
    if (days < 0 || days > 365) {
      return res.status(400).json({ message: 'overdueAlertDays must be between 0 and 365.' });
    }

    const strDays = String(days);
    await query(
      `IF EXISTS (SELECT 1 FROM AppSettings WHERE SettingKey = 'task_overdue_alert_days')
       BEGIN
           UPDATE AppSettings SET SettingValue = ?, UpdatedAt = GETDATE() WHERE SettingKey = 'task_overdue_alert_days'
       END
       ELSE
       BEGIN
           INSERT INTO AppSettings (SettingKey, SettingValue, UpdatedAt) VALUES ('task_overdue_alert_days', ?, GETDATE())
       END`,
      [strDays, strDays]
    );

    await logUserActivity(
      requesterId,
      'Tasks',
      'Update Overdue Config',
      'Overdue Alert Days',
      null,
      `Set task overdue alert threshold to ${days} day(s)`,
      null,
      null,
      req
    );

    return res.json({
      status: 'success',
      overdueAlertDays: days,
      message: `Overdue alert threshold saved (${days} day${days === 1 ? '' : 's'}).`
    });
  })
);

// POST /tasks/add_comment(.php)
registerBoth(
  router,
  'post',
  '/add_comment',
  asyncHandler(async (req, res) => {
    const { taskId, userId, content } = req.body || {};
    if (taskId === undefined || userId === undefined || content === undefined) {
      return res.status(400).json({ message: 'Missing data' });
    }
    await query('INSERT INTO TaskComments (TaskId, UserId, Content) VALUES (?, ?, ?)', [
      taskId,
      userId,
      content
    ]);
    return res.json({ message: 'Comment added successfully' });
  })
);

// GET /tasks/get_comments(.php)
registerBoth(
  router,
  'get',
  '/get_comments',
  asyncHandler(async (req, res) => {
    const taskId = req.query.taskId;
    if (!taskId) return res.status(400).json({ message: 'Missing taskId' });

    await ensureUsersFullNameColumn();
    const uDisplay = userDisplayNameSql('u');
    const result = await query(
      `SELECT c.Id, c.Content, c.CreatedAt, ${uDisplay} as AuthorName, u.Id as AuthorId
       FROM TaskComments c
       JOIN Users u ON c.UserId = u.Id
       WHERE c.TaskId = ?
       ORDER BY c.CreatedAt ASC`,
      [taskId]
    );

    const comments = (result.recordset || []).map((row) => ({
      id: row.Id,
      content: row.Content,
      createdAt: formatDateTime(row.CreatedAt),
      authorName: row.AuthorName,
      authorId: row.AuthorId
    }));
    return res.json(comments);
  })
);

// POST /tasks/attach_file(.php)
registerBoth(
  router,
  'post',
  '/attach_file',
  asyncHandler(async (req, res) => {
    const { taskId, fileId } = req.body || {};
    if (!taskId || !fileId) return res.status(400).json({ message: 'Incomplete data.' });

    const chk = await query('SELECT Id FROM TaskAttachments WHERE TaskId = ? AND FileId = ?', [
      taskId,
      fileId
    ]);
    if (chk.recordset?.length > 0) {
      return res.status(409).json({ message: 'File already attached.' });
    }

    await query('INSERT INTO TaskAttachments (TaskId, FileId) VALUES (?, ?)', [taskId, fileId]);
    return res.status(201).json({ message: 'File attached successfully.' });
  })
);

// GET /tasks/get_attachments(.php)
registerBoth(
  router,
  'get',
  '/get_attachments',
  asyncHandler(async (req, res) => {
    const taskId = req.query.taskId;
    if (!taskId) return res.status(400).json({ message: 'Missing taskId.' });

    const result = await query(
      `WITH FolderPaths (Id, FullPath) AS (
          SELECT Id, CAST('Home > ' + FileName AS NVARCHAR(MAX))
          FROM Files
          WHERE ParentId IS NULL AND IsFolder = 1
          UNION ALL
          SELECT f.Id, CAST(p.FullPath + ' > ' + f.FileName AS NVARCHAR(MAX))
          FROM Files f
          JOIN FolderPaths p ON f.ParentId = p.Id
          WHERE f.IsFolder = 1
      )
      SELECT CAST(a.Id AS NVARCHAR(36)) as AttachmentId,
             CAST(f.Id AS NVARCHAR(36)) as FileId,
             f.FileName as Name,
             f.FileSize as Size,
             ISNULL(fp.FullPath, 'Home') as LogicalPath,
             a.CreatedAt
      FROM TaskAttachments a
      JOIN Files f ON a.FileId = f.Id
      LEFT JOIN FolderPaths fp ON f.ParentId = fp.Id
      WHERE a.TaskId = ?
      ORDER BY a.CreatedAt DESC`,
      [taskId]
    );

    const base = apiBaseUrl(req);
    const attachments = (result.recordset || []).map((row) => ({
      id: row.AttachmentId,
      fileId: row.FileId,
      name: row.Name,
      extension: path.extname(row.Name || '').replace(/^\./, ''),
      size: row.Size,
      url: `${base}/files/download.php?id=${row.FileId}`,
      path: row.LogicalPath,
      createdAt: formatDateTime(row.CreatedAt)
    }));
    return res.json(attachments);
  })
);

// GET/DELETE /tasks/remove_attachment(.php)
const removeAttachmentHandler = asyncHandler(async (req, res) => {
  const id = req.query.id ?? req.body?.id;
  if (!id) return res.status(400).json({ message: 'Missing attachment id.' });

  await query('DELETE FROM TaskAttachments WHERE Id = ?', [id]);
  return res.status(200).json({ message: 'Attachment removed successfully.' });
});
registerBoth(router, 'get', '/remove_attachment', removeAttachmentHandler);
registerBoth(router, 'delete', '/remove_attachment', removeAttachmentHandler);

// GET /tasks/get_subtasks(.php)
registerBoth(
  router,
  'get',
  '/get_subtasks',
  asyncHandler(async (req, res) => {
    const parentTaskId = req.query.parentTaskId;
    if (!parentTaskId) return res.status(400).json({ message: 'Missing parentTaskId.' });

    await ensureUsersFullNameColumn();
    const auDisplay = userDisplayNameSql('au');
    const cuDisplay = userDisplayNameSql('cu');

    const result = await query(
      `SELECT CAST(t.Id AS NVARCHAR(36)) as Id, t.Title, t.Description, t.Status, t.Priority,
              t.DueDate, t.CreatedAt, t.CompletedAt, t.UpdatedAt,
              CAST(t.ParentTaskId AS NVARCHAR(36)) as ParentTaskId,
              CAST(ta.UserId AS NVARCHAR(20)) as AssigneeId, ${auDisplay} as AssigneeName,
              t.CreatedByUserId, ${cuDisplay} as CreatedByName
       FROM Tasks t
       LEFT JOIN TaskAssignments ta ON t.Id = ta.TaskId
       LEFT JOIN Users au ON ta.UserId = au.Id
       JOIN Users cu ON t.CreatedByUserId = cu.Id
       WHERE t.ParentTaskId = ?
       ORDER BY t.CreatedAt ASC`,
      [parentTaskId]
    );

    const tasksMap = new Map();
    for (const row of result.recordset || []) {
      const taskId = row.Id;
      if (!tasksMap.has(taskId)) {
        tasksMap.set(taskId, {
          id: taskId,
          title: row.Title,
          description: row.Description,
          status: row.Status,
          priority: row.Priority,
          dueDate: formatDateTime(row.DueDate),
          createdAt: formatDateTime(row.CreatedAt),
          updatedAt: formatDateTime(row.UpdatedAt),
          completedAt: formatDateTime(row.CompletedAt),
          parentTaskId: row.ParentTaskId,
          assignees: [],
          createdByUserId: row.CreatedByUserId,
          createdByName: row.CreatedByName
        });
      }
      if (row.AssigneeId) {
        tasksMap.get(taskId).assignees.push({
          id: row.AssigneeId,
          name: row.AssigneeName
        });
      }
    }

    return res.json(Array.from(tasksMap.values()));
  })
);

// GET /tasks/user_task_stats(.php)
registerBoth(
  router,
  'get',
  '/user_task_stats',
  asyncHandler(async (_req, res) => {
    await ensureUsersFullNameColumn();
    const uDisplay = userDisplayNameSql('u');
    const puDisplay = userDisplayNameSql('pu');

    const result = await query(
      `SELECT u.Id, u.Username, ${uDisplay} as DisplayName, u.Role,
              CAST(u.ParentUserId AS NVARCHAR(36)) as ParentUserId, ${puDisplay} as ParentName,
              COUNT(DISTINCT ta.TaskId) as TotalTasks,
              COUNT(DISTINCT CASE WHEN t.Status IN ('Done', 'Completed') THEN ta.TaskId END) as CompletedTasks,
              COUNT(DISTINCT CASE WHEN t.Status = 'In Progress' THEN ta.TaskId END) as InProgressTasks,
              COUNT(DISTINCT CASE WHEN t.Status NOT IN ('Done', 'Completed', 'In Progress') AND t.Id IS NOT NULL THEN ta.TaskId END) as PendingTasks
       FROM Users u
       LEFT JOIN Users pu ON CAST(u.ParentUserId AS NVARCHAR(36)) = CAST(pu.Id AS NVARCHAR(36))
       LEFT JOIN TaskAssignments ta ON CAST(u.Id AS NVARCHAR(36)) = CAST(ta.UserId AS NVARCHAR(36))
       LEFT JOIN Tasks t ON ta.TaskId = t.Id
       GROUP BY u.Id, u.Username, u.FullName, u.Role, u.ParentUserId, pu.Username, pu.FullName`
    );

    const stats = (result.recordset || []).map((row) => {
      const total = safeInt(row.TotalTasks, 0);
      const completed = safeInt(row.CompletedTasks, 0);
      return {
        id: String(row.Id),
        name: row.DisplayName,
        email: row.Username,
        role: row.Role,
        parentUserId: normalizeParentUserId(row.ParentUserId),
        parentName: row.ParentName || null,
        totalTasks: total,
        completedTasks: completed,
        inProgressTasks: safeInt(row.InProgressTasks, 0),
        pendingTasks: safeInt(row.PendingTasks, 0),
        completionRate: total > 0 ? Math.round((completed / total) * 100) : 0
      };
    });

    return res.json(buildUserHierarchyTree(stats));
  })
);

// GET /tasks/hierarchy_tasks_list(.php)
registerBoth(
  router,
  'get',
  '/hierarchy_tasks_list',
  asyncHandler(async (_req, res) => {
    await ensureUsersFullNameColumn();
    const cuDisplay = userDisplayNameSql('cu');
    const stAuDisplay = userDisplayNameSql('st_au');

    const result = await query(
      `SELECT CAST(pt.Id AS NVARCHAR(36)) as ParentTaskId,
              pt.Title as ParentTitle,
              pt.Status as ParentStatus,
              pt.Priority as ParentPriority,
              ${cuDisplay} as ParentCreatorName,
              CAST(st.Id AS NVARCHAR(36)) as SubTaskId,
              st.Title as SubTaskTitle,
              st.Status as SubTaskStatus,
              st.Priority as SubTaskPriority,
              ${stAuDisplay} as SubTaskAssigneeName
       FROM Tasks pt
       JOIN Users cu ON pt.CreatedByUserId = cu.Id
       LEFT JOIN Tasks st ON st.ParentTaskId = pt.Id
       LEFT JOIN TaskAssignments st_ta ON st.Id = st_ta.TaskId
       LEFT JOIN Users st_au ON st_ta.UserId = st_au.Id
       WHERE pt.ParentTaskId IS NULL
       ORDER BY pt.CreatedAt DESC, st.CreatedAt ASC`
    );

    const parentsMap = new Map();
    for (const row of result.recordset || []) {
      const pId = row.ParentTaskId;
      if (!parentsMap.has(pId)) {
        parentsMap.set(pId, {
          parentTaskId: pId,
          parentTitle: row.ParentTitle,
          parentStatus: row.ParentStatus,
          parentPriority: row.ParentPriority,
          parentCreatorName: row.ParentCreatorName,
          totalSubTasks: 0,
          completedSubTasks: 0,
          subTasks: []
        });
      }

      if (row.SubTaskId) {
        const list = parentsMap.get(pId).subTasks;
        let existing = list.find((s) => s.subTaskId === row.SubTaskId);
        if (existing) {
          if (row.SubTaskAssigneeName && !existing.assignees.includes(row.SubTaskAssigneeName)) {
            existing.assignees.push(row.SubTaskAssigneeName);
          }
        } else {
          list.push({
            subTaskId: row.SubTaskId,
            subTaskTitle: row.SubTaskTitle,
            subTaskStatus: row.SubTaskStatus,
            subTaskPriority: row.SubTaskPriority,
            assignees: row.SubTaskAssigneeName ? [row.SubTaskAssigneeName] : []
          });
        }
      }
    }

    const out = [];
    for (const p of parentsMap.values()) {
      const totalSub = p.subTasks.length;
      const completedSub = p.subTasks.filter((s) =>
        ['Done', 'Completed'].includes(s.subTaskStatus)
      ).length;
      p.totalSubTasks = totalSub;
      p.completedSubTasks = completedSub;
      p.subTaskProgressRate = totalSub > 0 ? Math.round((completedSub / totalSub) * 100) : 0;
      out.push(p);
    }

    return res.json(out);
  })
);

module.exports = router;
