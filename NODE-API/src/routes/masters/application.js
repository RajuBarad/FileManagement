const path = require('path');
const express = require('express');
const { query, formatSqlError } = require('../../config/db');
const {
  registerBoth,
  asyncHandler,
  formatDate,
  formatDateTime,
  apiBaseUrl,
  safeInt,
  normalizeNullableInt
} = require('../../utils/helpers');

const router = express.Router();

// GET /masters/application/list(.php)
registerBoth(
  router,
  'get',
  '/list',
  asyncHandler(async (_req, res) => {
    const result = await query(
      `SELECT a.Id, a.VisitingDate, a.VisitorName, a.MobileNo, a.VillageId, v.Name as VillageName,
              t.Id as TalukaId, t.Name as TalukaName, d.Name as DistrictName, s.Name as StateName, c.Name as CountryName,
              a.Description, a.Reference, a.ChannelId, ch.Name as ChannelName, a.FollowupId, f.Name as FollowupName, a.CreatedAt,
              a.ClientId, cl.Name as ClientName,
              CAST(aa.UserId AS NVARCHAR(20)) as AssigneeId, au.Username as AssigneeName,
              f.IsCompleted as IsCompleted, a.IsClosed as IsClosed
       FROM Applications a
       JOIN Villages v ON a.VillageId = v.Id
       JOIN Talukas t ON v.TalukaId = t.Id
       JOIN Districts d ON t.DistrictId = d.Id
       JOIN States s ON d.StateId = s.Id
       JOIN Countries c ON s.CountryId = c.Id
       LEFT JOIN Clients cl ON a.ClientId = cl.Id
       LEFT JOIN Channels ch ON a.ChannelId = ch.Id
       LEFT JOIN Followups f ON a.FollowupId = f.Id
       LEFT JOIN ApplicationAssignments aa ON a.Id = aa.ApplicationId
       LEFT JOIN Users au ON aa.UserId = au.Id
       ORDER BY a.VisitingDate DESC, a.Id DESC`
    );

    const appsMap = new Map();
    for (const row of result.recordset || []) {
      const appId = row.Id;
      if (!appsMap.has(appId)) {
        appsMap.set(appId, {
          id: appId,
          visitingDate: formatDate(row.VisitingDate),
          clientId: row.ClientId ? safeInt(row.ClientId) : null,
          clientName: row.ClientName,
          visitorName: row.VisitorName || row.ClientName,
          mobileNo: row.MobileNo,
          villageId: row.VillageId,
          villageName: row.VillageName,
          talukaId: row.TalukaId,
          talukaName: row.TalukaName,
          districtName: row.DistrictName,
          stateName: row.StateName,
          countryName: row.CountryName,
          description: row.Description,
          reference: row.Reference,
          channelId: row.ChannelId ? safeInt(row.ChannelId) : null,
          channelName: row.ChannelName,
          followupId: row.FollowupId ? safeInt(row.FollowupId) : null,
          followupName: row.FollowupName,
          isCompleted: Boolean(row.IsCompleted),
          isClosed: Boolean(row.IsClosed),
          createdAt: formatDateTime(row.CreatedAt),
          assignees: []
        });
      }
      if (row.AssigneeId) {
        appsMap.get(appId).assignees.push({
          id: safeInt(row.AssigneeId),
          name: row.AssigneeName
        });
      }
    }

    return res.json(Array.from(appsMap.values()));
  })
);

// POST /masters/application/create(.php)
registerBoth(
  router,
  'post',
  '/create',
  asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.visitingDate || !data.visitorName || !data.villageId) {
      return res.status(400).json({ message: 'Unable to create application. Data is incomplete.' });
    }

    let channelId = normalizeNullableInt(data.channelId);
    if (channelId === null) {
      const def = await query('SELECT TOP 1 Id FROM Channels WHERE IsDefault = 1');
      if (def.recordset?.[0]) channelId = safeInt(def.recordset[0].Id);
    }

    let followupId = normalizeNullableInt(data.followupId);
    if (followupId === null) {
      const defF = await query('SELECT TOP 1 Id FROM Followups WHERE IsDefault = 1');
      if (defF.recordset?.[0]) {
        followupId = safeInt(defF.recordset[0].Id);
      } else {
        const fb = await query('SELECT TOP 1 Id FROM Followups ORDER BY Sequence ASC');
        if (fb.recordset?.[0]) followupId = safeInt(fb.recordset[0].Id);
      }
    }

    const clientId = normalizeNullableInt(data.clientId);
    try {
      const insRes = await query(
        `INSERT INTO Applications (VisitingDate, VisitorName, MobileNo, VillageId, Description, Reference, ChannelId, FollowupId, ClientId)
         OUTPUT INSERTED.Id VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.visitingDate,
          data.visitorName,
          data.mobileNo ?? null,
          data.villageId,
          data.description ?? null,
          data.reference ?? null,
          channelId,
          followupId,
          clientId
        ]
      );
      const appId = insRes.recordset?.[0]?.Id;
      if (Array.isArray(data.assignedToUserIds)) {
        for (const uid of data.assignedToUserIds) {
          await query('INSERT INTO ApplicationAssignments (ApplicationId, UserId) VALUES (?, ?)', [
            appId,
            safeInt(uid)
          ]);
        }
      }
      return res.status(201).json({ message: 'Application was created.', id: appId });
    } catch (err) {
      return res
        .status(500)
        .json({ message: 'Unable to create application.', error: formatSqlError(err) });
    }
  })
);

// POST/PUT /masters/application/update(.php)
const updateAppHandler = asyncHandler(async (req, res) => {
  const data = req.body || {};
  if (!data.id || !data.visitingDate || !data.visitorName || !data.villageId) {
    return res.status(400).json({ message: 'Unable to update application. Data is incomplete.' });
  }

  const channelId = normalizeNullableInt(data.channelId);
  const followupId = normalizeNullableInt(data.followupId);
  const clientId = normalizeNullableInt(data.clientId);

  try {
    await query(
      `UPDATE Applications
       SET VisitingDate = ?, VisitorName = ?, MobileNo = ?, VillageId = ?, Description = ?,
           Reference = ?, ChannelId = ?, FollowupId = ?, ClientId = ?
       WHERE Id = ?`,
      [
        data.visitingDate,
        data.visitorName,
        data.mobileNo ?? null,
        data.villageId,
        data.description ?? null,
        data.reference ?? null,
        channelId,
        followupId,
        clientId,
        data.id
      ]
    );
    await query('DELETE FROM ApplicationAssignments WHERE ApplicationId = ?', [data.id]);
    if (Array.isArray(data.assignedToUserIds)) {
      for (const uid of data.assignedToUserIds) {
        await query('INSERT INTO ApplicationAssignments (ApplicationId, UserId) VALUES (?, ?)', [
          data.id,
          safeInt(uid)
        ]);
      }
    }
    return res.json({ message: 'Application was updated.' });
  } catch (err) {
    return res
      .status(500)
      .json({ message: 'Unable to update application.', error: formatSqlError(err) });
  }
});
registerBoth(router, 'post', '/update', updateAppHandler);
registerBoth(router, 'put', '/update', updateAppHandler);

// POST/DELETE /masters/application/delete(.php)
const deleteAppHandler = asyncHandler(async (req, res) => {
  const id = req.body?.id ?? req.query?.id;
  if (!id) {
    return res.status(400).json({ message: 'Unable to delete application. Data is incomplete.' });
  }
  await query('DELETE FROM Applications WHERE Id = ?', [id]);
  return res.json({ message: 'Application was deleted.' });
});
registerBoth(router, 'post', '/delete', deleteAppHandler);
registerBoth(router, 'delete', '/delete', deleteAppHandler);

// POST /masters/application/update_channel(.php)
registerBoth(
  router,
  'post',
  '/update_channel',
  asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.id) {
      return res.status(400).json({ message: 'Unable to update task channel. Data is incomplete.' });
    }
    await query('UPDATE Applications SET ChannelId = ? WHERE Id = ?', [
      normalizeNullableInt(data.channelId),
      data.id
    ]);
    return res.json({ message: 'Task channel was updated.' });
  })
);

// POST /masters/application/update_followup(.php)
registerBoth(
  router,
  'post',
  '/update_followup',
  asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.id) {
      return res.status(400).json({ message: 'Unable to update task followup. Data is incomplete.' });
    }
    await query('UPDATE Applications SET FollowupId = ? WHERE Id = ?', [
      normalizeNullableInt(data.followupId),
      data.id
    ]);
    return res.json({ message: 'Task followup was updated.' });
  })
);

// POST /masters/application/mark_completed(.php)
registerBoth(
  router,
  'post',
  '/mark_completed',
  asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.id) {
      return res.status(400).json({ message: 'Unable to update task status. Data is incomplete.' });
    }

    let followupId = null;
    const fRes = await query('SELECT TOP 1 Id FROM Followups WHERE IsCompleted = 1');
    if (fRes.recordset?.[0]) {
      followupId = safeInt(fRes.recordset[0].Id);
    } else {
      const fb = await query("SELECT TOP 1 Id FROM Followups WHERE Name = 'Completed'");
      if (fb.recordset?.[0]) followupId = safeInt(fb.recordset[0].Id);
    }

    if (followupId === null) {
      return res.status(404).json({ message: 'Completed followup status not found in database.' });
    }

    await query('UPDATE Applications SET FollowupId = ? WHERE Id = ?', [followupId, data.id]);
    return res.json({ message: 'Task was marked as completed.' });
  })
);

// POST /masters/application/close_task(.php)
registerBoth(
  router,
  'post',
  '/close_task',
  asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.id) return res.status(400).json({ message: 'Unable to close task. Data is incomplete.' });
    await query('UPDATE Applications SET IsClosed = 1 WHERE Id = ?', [data.id]);
    return res.json({ message: 'Task was successfully closed and archived.' });
  })
);

// POST /masters/application/reopen_task(.php)
registerBoth(
  router,
  'post',
  '/reopen_task',
  asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.id) return res.status(400).json({ message: 'Unable to reopen task. Data is incomplete.' });
    await query('UPDATE Applications SET IsClosed = 0 WHERE Id = ?', [data.id]);
    return res.json({ message: 'Task was successfully reopened and set to active.' });
  })
);

// POST /masters/application/add_comment(.php)
registerBoth(
  router,
  'post',
  '/add_comment',
  asyncHandler(async (req, res) => {
    const { applicationId, userId, content } = req.body || {};
    if (applicationId === undefined || userId === undefined || content === undefined) {
      return res.status(400).json({ message: 'Incomplete data.' });
    }
    await query('INSERT INTO ApplicationComments (ApplicationId, UserId, Content) VALUES (?, ?, ?)', [
      applicationId,
      userId,
      content
    ]);
    return res.status(201).json({ message: 'Comment added successfully.' });
  })
);

// GET /masters/application/get_comments(.php)
registerBoth(
  router,
  'get',
  '/get_comments',
  asyncHandler(async (req, res) => {
    const applicationId = req.query.applicationId;
    if (!applicationId) return res.status(400).json({ message: 'Missing applicationId' });

    const result = await query(
      `SELECT c.Id, c.Content, c.CreatedAt, u.Username as AuthorName, u.Id as AuthorId
       FROM ApplicationComments c
       JOIN Users u ON c.UserId = u.Id
       WHERE c.ApplicationId = ?
       ORDER BY c.CreatedAt ASC`,
      [applicationId]
    );
    return res.json(
      (result.recordset || []).map((row) => ({
        id: row.Id,
        content: row.Content,
        createdAt: formatDateTime(row.CreatedAt),
        authorName: row.AuthorName,
        authorId: row.AuthorId
      }))
    );
  })
);

// POST /masters/application/attach_file(.php)
registerBoth(
  router,
  'post',
  '/attach_file',
  asyncHandler(async (req, res) => {
    const { applicationId, fileId } = req.body || {};
    if (!applicationId || !fileId) return res.status(400).json({ message: 'Incomplete data.' });

    const chk = await query(
      'SELECT Id FROM ApplicationAttachments WHERE ApplicationId = ? AND FileId = ?',
      [applicationId, fileId]
    );
    if (chk.recordset?.length > 0) {
      return res.status(409).json({ message: 'File already attached.' });
    }
    await query('INSERT INTO ApplicationAttachments (ApplicationId, FileId) VALUES (?, ?)', [
      applicationId,
      fileId
    ]);
    return res.status(201).json({ message: 'File attached successfully.' });
  })
);

// GET /masters/application/get_attachments(.php)
registerBoth(
  router,
  'get',
  '/get_attachments',
  asyncHandler(async (req, res) => {
    const applicationId = req.query.applicationId;
    if (!applicationId) return res.status(400).json({ message: 'Missing applicationId.' });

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
      FROM ApplicationAttachments a
      JOIN Files f ON a.FileId = f.Id
      LEFT JOIN FolderPaths fp ON f.ParentId = fp.Id
      WHERE a.ApplicationId = ?
      ORDER BY a.CreatedAt DESC`,
      [applicationId]
    );

    const base = apiBaseUrl(req);
    return res.json(
      (result.recordset || []).map((row) => ({
        id: row.AttachmentId,
        fileId: row.FileId,
        name: row.Name,
        extension: path.extname(row.Name || '').replace(/^\./, ''),
        size: row.Size,
        url: `${base}/files/download.php?id=${row.FileId}`,
        path: row.LogicalPath,
        createdAt: formatDateTime(row.CreatedAt)
      }))
    );
  })
);

// GET/DELETE /masters/application/remove_attachment(.php)
const removeAttachmentHandler = asyncHandler(async (req, res) => {
  const id = req.query.id ?? req.body?.id;
  if (!id) return res.status(400).json({ message: 'Missing attachment id.' });
  await query('DELETE FROM ApplicationAttachments WHERE Id = ?', [id]);
  return res.json({ message: 'Attachment removed successfully.' });
});
registerBoth(router, 'get', '/remove_attachment', removeAttachmentHandler);
registerBoth(router, 'delete', '/remove_attachment', removeAttachmentHandler);

module.exports = router;
