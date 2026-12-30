const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const archiver = require('archiver');
const env = require('../config/env');
const { query, withTransaction } = require('../config/db');
const {
  registerBoth,
  asyncHandler,
  formatDateTime,
  apiBaseUrl,
  ensureDirSync,
  sanitizeFileName,
  resolveUploadPath,
  safeInt,
  normalizeNullableGuid
} = require('../utils/helpers');
const { createNotification } = require('../services/notifications');
const { logUserActivity } = require('../services/activityLogger');

const router = express.Router();

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureDirSync(env.uploadsDir);
    cb(null, env.uploadsDir);
  },
  filename: (_req, file, cb) => {
    const baseName = sanitizeFileName(file.originalname);
    cb(null, `${Math.floor(Date.now() / 1000)}_${baseName}`);
  }
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: env.maxUploadBytes }
});

async function hasFolderAccess(folderId, userId, requireNotDeleted = true) {
  const deletedFilter = requireNotDeleted ? 'AND IsDeleted = 0' : '';
  const res = await query(
    `WITH Hierarchy AS (
        SELECT Id, ParentId, OwnerId FROM Files WHERE Id = ? ${deletedFilter}
        UNION ALL
        SELECT f.Id, f.ParentId, f.OwnerId FROM Files f
        INNER JOIN Hierarchy h ON f.Id = h.ParentId
     )
     SELECT COUNT(*) as cnt
     FROM Hierarchy h
     LEFT JOIN GenericShares gs ON h.Id = gs.FileId
     WHERE h.OwnerId = ? OR gs.SharedWithUserId = ?`,
    [folderId, userId, userId]
  );
  return safeInt(res.recordset?.[0]?.cnt, 0) > 0;
}

function mapFileRow(row, baseUrl, extra = {}) {
  return {
    id: row.Id,
    name: row.FileName,
    type: row.IsFolder ? 'folder' : 'file',
    size: row.FileSize,
    ownerId: row.OwnerId,
    ownerName: row.OwnerName,
    parentId: row.ParentId,
    accessType: row.AccessType,
    url: `${baseUrl}/files/download.php?id=${row.Id}`,
    isStarred: Boolean(row.IsStarred),
    isShared: Boolean(row.IsShared),
    isLocked: Boolean(row.IsLocked),
    lockedByUserId: row.LockedByUserId ?? null,
    lockedByUserName: row.LockedByUserName ?? null,
    lockedOn: formatDateTime(row.LockedOn),
    isDeleted: Boolean(row.IsDeleted),
    deletedAt: formatDateTime(row.DeletedAt),
    deletedByName: row.DeletedByName ?? null,
    lastModified: formatDateTime(row.LastModified),
    ...extra
  };
}

// GET /files/list(.php)
registerBoth(
  router,
  'get',
  '/list',
  asyncHandler(async (req, res) => {
    const userId = req.query.userId;
    if (!userId) return res.status(400).json({ message: 'Missing userId.' });

    const parentId = normalizeNullableGuid(req.query.parentId);
    const page = Math.max(1, safeInt(req.query.page, 1));
    const limit = Math.max(1, Math.min(500, safeInt(req.query.limit, 50)));
    const offset = (page - 1) * limit;
    const filter = req.query.filter ? String(req.query.filter) : null;

    let sqlText;
    let params;

    if (parentId === null) {
      if (filter === 'starred') {
        sqlText = `
          SELECT DISTINCT CAST(f.Id AS NVARCHAR(36)) as Id, f.FileName, f.FilePath, f.FileSize, f.OwnerId,
                 CAST(f.ParentId AS NVARCHAR(36)) as ParentId, f.IsFolder, u.Username as OwnerName,
                 CASE WHEN f.OwnerId = ? THEN 'Owned' ELSE 'Shared' END as AccessType,
                 f.IsShared, f.IsLocked, f.LockedByUserId, f.LockedOn, lu.Username as LockedByUserName,
                 CAST(1 AS BIT) as IsStarred, f.IsDeleted, f.DeletedAt, f.LastModified
          FROM Files f
          JOIN Users u ON f.OwnerId = u.Id
          LEFT JOIN Users lu ON f.LockedByUserId = lu.Id
          JOIN StarredFiles sf ON f.Id = sf.FileId
          WHERE sf.UserId = ? AND f.IsDeleted = 0
          ORDER BY f.IsFolder DESC, f.FileName ASC
          OFFSET ? ROWS FETCH NEXT ? ROWS ONLY`;
        params = [userId, userId, offset, limit];
      } else if (filter === 'trash') {
        try {
          await query('DELETE FROM Files WHERE IsDeleted = 1 AND DeletedAt < DATEADD(day, -30, GETDATE())');
        } catch (_) {
          // ignore cleanup failure
        }
        sqlText = `
          SELECT CAST(f.Id AS NVARCHAR(36)) as Id, f.FileName, f.FilePath, f.FileSize, f.OwnerId,
                 CAST(f.ParentId AS NVARCHAR(36)) as ParentId, f.IsFolder, u.Username as OwnerName,
                 CASE WHEN f.OwnerId = ? THEN 'Owned' ELSE 'Shared' END as AccessType,
                 f.IsShared, f.IsLocked, f.LockedByUserId, f.LockedOn, lu.Username as LockedByUserName,
                 CASE WHEN sf.Id IS NOT NULL THEN 1 ELSE 0 END as IsStarred, f.IsDeleted, f.DeletedAt, f.LastModified,
                 dbu.Username as DeletedByName
          FROM Files f
          JOIN Users u ON f.OwnerId = u.Id
          LEFT JOIN Users lu ON f.LockedByUserId = lu.Id
          LEFT JOIN Users dbu ON f.DeletedByUserId = dbu.Id
          LEFT JOIN StarredFiles sf ON f.Id = sf.FileId AND sf.UserId = ?
          WHERE f.OwnerId = ? AND f.IsDeleted = 1
          ORDER BY f.DeletedAt DESC
          OFFSET ? ROWS FETCH NEXT ? ROWS ONLY`;
        params = [userId, userId, userId, offset, limit];
      } else if (filter === 'recent') {
        sqlText = `
          SELECT CAST(f.Id AS NVARCHAR(36)) as Id, f.FileName, f.FilePath, f.FileSize, f.OwnerId,
                 CAST(f.ParentId AS NVARCHAR(36)) as ParentId, f.IsFolder, u.Username as OwnerName,
                 CASE WHEN f.OwnerId = ? THEN 'Owned' ELSE 'Shared' END as AccessType,
                 f.IsShared, f.IsLocked, f.LockedByUserId, f.LockedOn, lu.Username as LockedByUserName,
                 CASE WHEN sf.Id IS NOT NULL THEN 1 ELSE 0 END as IsStarred, f.IsDeleted, f.DeletedAt, f.LastModified
          FROM Files f
          JOIN Users u ON f.OwnerId = u.Id
          LEFT JOIN Users lu ON f.LockedByUserId = lu.Id
          LEFT JOIN StarredFiles sf ON f.Id = sf.FileId AND sf.UserId = ?
          WHERE (f.OwnerId = ? OR f.Id IN (SELECT FileId FROM GenericShares WHERE SharedWithUserId = ?))
            AND f.IsDeleted = 0
          ORDER BY f.LastModified DESC
          OFFSET ? ROWS FETCH NEXT ? ROWS ONLY`;
        params = [userId, userId, userId, userId, offset, limit];
      } else if (filter === 'shared') {
        sqlText = `
          SELECT DISTINCT CAST(f.Id AS NVARCHAR(36)) as Id, f.FileName, f.FilePath, f.FileSize, f.OwnerId,
                 CAST(f.ParentId AS NVARCHAR(36)) as ParentId, f.IsFolder, u.Username as OwnerName,
                 CASE WHEN f.OwnerId = ? THEN 'Owned' ELSE 'Shared' END as AccessType,
                 f.IsShared, f.IsLocked, f.LockedByUserId, f.LockedOn, lu.Username as LockedByUserName,
                 CASE WHEN sf.Id IS NOT NULL THEN 1 ELSE 0 END as IsStarred, f.IsDeleted, f.DeletedAt, f.LastModified
          FROM Files f
          JOIN Users u ON f.OwnerId = u.Id
          LEFT JOIN Users lu ON f.LockedByUserId = lu.Id
          LEFT JOIN GenericShares gs ON f.Id = gs.FileId
          LEFT JOIN StarredFiles sf ON f.Id = sf.FileId AND sf.UserId = ?
          WHERE (gs.SharedWithUserId = ? OR (f.OwnerId = ? AND f.IsShared = 1))
            AND f.IsDeleted = 0
          ORDER BY f.IsFolder DESC, f.FileName ASC
          OFFSET ? ROWS FETCH NEXT ? ROWS ONLY`;
        params = [userId, userId, userId, userId, offset, limit];
      } else {
        sqlText = `
          SELECT CAST(f.Id AS NVARCHAR(36)) as Id, f.FileName, f.FilePath, f.FileSize, f.OwnerId,
                 CAST(f.ParentId AS NVARCHAR(36)) as ParentId, f.IsFolder, u.Username as OwnerName,
                 'Owned' as AccessType, f.IsShared, f.IsLocked, f.LockedByUserId, f.LockedOn, lu.Username as LockedByUserName,
                 CASE WHEN sf.Id IS NOT NULL THEN 1 ELSE 0 END as IsStarred, f.IsDeleted, f.DeletedAt, f.LastModified
          FROM Files f
          INNER JOIN Users u ON f.OwnerId = u.Id
          LEFT JOIN Users lu ON f.LockedByUserId = lu.Id
          LEFT JOIN StarredFiles sf ON f.Id = sf.FileId AND sf.UserId = ?
          WHERE f.OwnerId = ? AND f.ParentId IS NULL AND f.IsDeleted = 0
          ORDER BY f.IsFolder DESC, f.FileName ASC
          OFFSET ? ROWS FETCH NEXT ? ROWS ONLY`;
        params = [userId, userId, offset, limit];
      }
    } else {
      const ok = await hasFolderAccess(parentId, userId, true);
      if (!ok) return res.json([]);

      sqlText = `
        SELECT CAST(f.Id AS NVARCHAR(36)) as Id, f.FileName, f.FilePath, f.FileSize, f.OwnerId,
               CAST(f.ParentId AS NVARCHAR(36)) as ParentId, f.IsFolder, u.Username as OwnerName,
               CASE WHEN f.OwnerId = ? THEN 'Owned' ELSE 'Shared' END as AccessType,
               f.IsShared, f.IsLocked, f.LockedByUserId, f.LockedOn, lu.Username as LockedByUserName,
               CASE WHEN sf.Id IS NOT NULL THEN 1 ELSE 0 END as IsStarred, f.IsDeleted, f.DeletedAt, f.LastModified
        FROM Files f
        JOIN Users u ON f.OwnerId = u.Id
        LEFT JOIN Users lu ON f.LockedByUserId = lu.Id
        LEFT JOIN StarredFiles sf ON f.Id = sf.FileId AND sf.UserId = ?
        WHERE f.ParentId = ? AND f.IsDeleted = 0
        ORDER BY f.IsFolder DESC, f.FileName ASC
        OFFSET ? ROWS FETCH NEXT ? ROWS ONLY`;
      params = [userId, userId, parentId, offset, limit];
    }

    const result = await query(sqlText, params);
    const base = apiBaseUrl(req);
    return res.json((result.recordset || []).map((row) => mapFileRow(row, base)));
  })
);

// POST /files/upload(.php) — supports JSON createFolder AND multipart/form-data file upload
registerBoth(
  router,
  'post',
  '/upload',
  (req, res, next) => {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (ct.includes('multipart/form-data')) {
      return upload.single('file')(req, res, (err) => {
        if (err) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({ message: 'File too large. Exceeds upload limit.' });
          }
          return res.status(400).json({ message: err.message });
        }
        return next();
      });
    }
    return next();
  },
  asyncHandler(async (req, res) => {
    const data = req.body && typeof req.body === 'object' ? req.body : {};

    // Mode 1: Create Folder (JSON)
    if (data.createFolder === true || data.createFolder === 'true') {
      const name = String(data.name || '').trim();
      const parentId = normalizeNullableGuid(data.parentId);
      const ownerId = data.ownerId;

      if (!name || ownerId === undefined) {
        return res.status(400).json({ message: 'Incomplete data.' });
      }

      if (parentId !== null) {
        const ok = await hasFolderAccess(parentId, ownerId, false);
        if (!ok) {
          return res.status(403).json({ message: 'No permission to create folder here.' });
        }
      }

      const dupSql =
        parentId === null
          ? 'SELECT Id FROM Files WHERE FileName = ? AND IsFolder = 1 AND IsDeleted = 0 AND ParentId IS NULL AND OwnerId = ?'
          : 'SELECT Id FROM Files WHERE FileName = ? AND IsFolder = 1 AND IsDeleted = 0 AND ParentId = ?';
      const dupParams = parentId === null ? [name, ownerId] : [name, parentId];
      const dupRes = await query(dupSql, dupParams);
      if (dupRes.recordset?.length > 0) {
        return res.status(409).json({ message: 'Folder with this name already exists.' });
      }

      const insRes = await query(
        "INSERT INTO Files (FileName, FilePath, OwnerId, ParentId, IsFolder) OUTPUT CAST(INSERTED.Id AS NVARCHAR(36)) as Id VALUES (?, '', ?, ?, 1)",
        [name, ownerId, parentId]
      );
      const folderId = insRes.recordset?.[0]?.Id;

      const sharedNames = [];
      if (Array.isArray(data.sharedWithUserIds) && data.sharedWithUserIds.length > 0) {
        await query('UPDATE Files SET IsShared = 1 WHERE Id = ?', [folderId]);
        for (const rawShareUid of data.sharedWithUserIds) {
          const shareUid = safeInt(rawShareUid, 0);
          if (shareUid <= 0 || shareUid === safeInt(ownerId, 0)) continue;

          const chkShare = await query(
            'SELECT Id FROM GenericShares WHERE FileId = ? AND SharedWithUserId = ?',
            [folderId, shareUid]
          );
          if (!chkShare.recordset?.length) {
            await query(
              "INSERT INTO GenericShares (FileId, SharedWithUserId, Permission) VALUES (?, ?, 'Read')",
              [folderId, shareUid]
            );
          }

          await createNotification(
            shareUid,
            'New Folder Shared',
            `A folder '${name}' has been shared with you.`,
            'FolderShare',
            folderId
          );

          const uRes = await query('SELECT Username FROM Users WHERE Id = ?', [shareUid]);
          if (uRes.recordset?.[0]?.Username) sharedNames.push(uRes.recordset[0].Username);
        }
      }

      let logDetails = `Created folder '${name}'`;
      if (sharedNames.length > 0) {
        logDetails += ` and shared with ${sharedNames.length} user(s): ${sharedNames.join(', ')}`;
      }
      await logUserActivity(ownerId, 'Files', 'Create Folder', name, folderId, logDetails, null, null, req);

      return res
        .status(201)
        .json({ message: 'Folder created.', id: folderId, sharedCount: sharedNames.length });
    }

    // Mode 2: File Upload (multipart)
    if (!req.file || req.body?.ownerId === undefined) {
      return res.status(400).json({ message: 'Incomplete data.' });
    }

    const ownerId = req.body.ownerId;
    const parentId = normalizeNullableGuid(req.body.parentId);
    const existingFileId = normalizeNullableGuid(req.body.existingFileId);

    if (parentId !== null) {
      const ok = await hasFolderAccess(parentId, ownerId, false);
      if (!ok) {
        try {
          fs.unlinkSync(req.file.path);
        } catch (_) {
          // ignore
        }
        return res.status(403).json({ message: 'No permission to upload to this folder.' });
      }
    }

    const fileName = sanitizeFileName(req.file.originalname);
    const dbTargetPath = `../uploads/${req.file.filename}`;
    const size = req.file.size;
    let uploadedFileId;

    if (existingFileId) {
      const lockRes = await query('SELECT IsLocked, LockedByUserId FROM Files WHERE Id = ?', [existingFileId]);
      const lockRow = lockRes.recordset?.[0];
      if (lockRow && lockRow.IsLocked && String(lockRow.LockedByUserId) !== String(ownerId)) {
        try {
          fs.unlinkSync(req.file.path);
        } catch (_) {
          // ignore
        }
        return res.status(409).json({ message: 'File is locked by another user. Cannot overwrite.' });
      }

      const oldRes = await query(
        'SELECT FilePath, FileName, FileSize FROM Files WHERE Id = ? AND OwnerId = ?',
        [existingFileId, ownerId]
      );
      const oldRow = oldRes.recordset?.[0];
      if (oldRow?.FilePath) {
        const oldFullPath = resolveUploadPath(oldRow.FilePath);
        if (oldFullPath && fs.existsSync(oldFullPath)) {
          ensureDirSync(env.versionsUploadsDir);
          const maxRes = await query(
            'SELECT MAX(VersionNumber) as MaxVer FROM FileVersions WHERE FileId = ?',
            [existingFileId]
          );
          const newVer = safeInt(maxRes.recordset?.[0]?.MaxVer, 0) + 1;
          const archivedName = `${existingFileId}_v${newVer}_${sanitizeFileName(oldRow.FileName)}`;
          const archivedFullPath = path.join(env.versionsUploadsDir, archivedName);
          const archivedDbPath = `../uploads/versions/${archivedName}`;

          fs.renameSync(oldFullPath, archivedFullPath);
          await query(
            `INSERT INTO FileVersions (FileId, VersionNumber, FilePath, FileName, FileSize, UploadedByUserId)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [existingFileId, newVer, archivedDbPath, oldRow.FileName, oldRow.FileSize, ownerId]
          );
        }
      }

      const updRes = await query(
        `UPDATE Files
         SET FilePath = ?, FileName = ?, FileSize = ?, UploadDate = GETDATE(),
             IsLocked = 0, LockedByUserId = NULL, LockedOn = NULL
         OUTPUT CAST(INSERTED.Id AS NVARCHAR(36)) as Id
         WHERE Id = ? AND OwnerId = ?`,
        [dbTargetPath, fileName, size, existingFileId, ownerId]
      );
      uploadedFileId = updRes.recordset?.[0]?.Id || existingFileId;
    } else {
      let finalParentId = parentId;
      const relPath = String(req.body?.relativePath || '').trim();
      if (relPath) {
        const folders = relPath.split('/').filter((f) => f && f !== '.');
        for (const folderName of folders) {
          const chkSql = finalParentId
            ? 'SELECT CAST(Id AS NVARCHAR(36)) as Id FROM Files WHERE FileName = ? AND ParentId = ? AND IsFolder = 1 AND IsDeleted = 0'
            : 'SELECT CAST(Id AS NVARCHAR(36)) as Id FROM Files WHERE FileName = ? AND ParentId IS NULL AND OwnerId = ? AND IsFolder = 1 AND IsDeleted = 0';
          const chkParams = finalParentId ? [folderName, finalParentId] : [folderName, ownerId];
          const chkRes = await query(chkSql, chkParams);
          if (chkRes.recordset?.[0]?.Id) {
            finalParentId = chkRes.recordset[0].Id;
          } else {
            const cRes = await query(
              "INSERT INTO Files (FileName, FilePath, OwnerId, ParentId, IsFolder, UploadDate) OUTPUT CAST(INSERTED.Id AS NVARCHAR(36)) as Id VALUES (?, '', ?, ?, 1, GETDATE())",
              [folderName, ownerId, finalParentId]
            );
            if (cRes.recordset?.[0]?.Id) finalParentId = cRes.recordset[0].Id;
          }
        }
      }

      const insRes = await query(
        'INSERT INTO Files (FileName, FilePath, FileSize, OwnerId, ParentId, IsFolder) OUTPUT CAST(INSERTED.Id AS NVARCHAR(36)) as Id VALUES (?, ?, ?, ?, ?, 0)',
        [fileName, dbTargetPath, size, ownerId, finalParentId]
      );
      uploadedFileId = insRes.recordset?.[0]?.Id;
    }

    await logUserActivity(
      ownerId,
      'Files',
      existingFileId ? 'Update Version' : 'Upload File',
      fileName,
      uploadedFileId,
      `Uploaded file '${fileName}' (${(size / 1024).toFixed(2)} KB)`,
      null,
      null,
      req
    );

    return res.status(201).json({ message: 'File uploaded successfully.', id: uploadedFileId });
  })
);

// GET /files/download(.php)
registerBoth(
  router,
  'get',
  '/download',
  asyncHandler(async (req, res) => {
    const fileId = req.query.id;
    const userId = req.query.userId;
    if (!fileId || !userId) return res.status(400).send('Missing ID or UserID');

    const result = await query(
      `WITH Hierarchy AS (
          SELECT Id, ParentId, OwnerId FROM Files WHERE Id = ? AND IsDeleted = 0
          UNION ALL
          SELECT f.Id, f.ParentId, f.OwnerId FROM Files f
          INNER JOIN Hierarchy h ON f.Id = h.ParentId
       )
       SELECT (SELECT COUNT(*) FROM Hierarchy h2
               LEFT JOIN GenericShares gs ON h2.Id = gs.FileId
               WHERE h2.OwnerId = ? OR gs.SharedWithUserId = ?) as hasAccess,
              f.FilePath, f.FileName, f.IsLocked, f.LockedByUserId
       FROM Files f
       WHERE f.Id = ?`,
      [fileId, userId, userId, fileId]
    );

    const row = result.recordset?.[0];
    if (!row || safeInt(row.hasAccess, 0) === 0) {
      return res.status(403).send('Permission denied or file not found.');
    }

    const fullPath = resolveUploadPath(row.FilePath);
    if (!fullPath || !fs.existsSync(fullPath)) {
      return res.status(404).send('Physical file not found.');
    }

    const isInline = String(req.query.inline || '') === 'true';
    const fileName = path.basename(row.FileName || fullPath);
    const ext = path.extname(fileName).replace(/^\./, '').toLowerCase();
    const stat = fs.statSync(fullPath);

    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', 'frame-ancestors *');
    res.setHeader('Content-Description', 'File Transfer');
    res.setHeader('Expires', '0');
    res.setHeader('Cache-Control', 'must-revalidate');
    res.setHeader('Pragma', 'public');
    res.setHeader('Content-Length', String(stat.size));

    if (isInline && (ext === 'pdf' || ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext))) {
      const contentType = ext === 'pdf' ? 'application/pdf' : `image/${ext === 'jpg' ? 'jpeg' : ext}`;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `inline; filename="${fileName.replace(/"/g, '')}"`);
    } else {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName.replace(/"/g, '')}"`);
    }

    return fs.createReadStream(fullPath).pipe(res);
  })
);

// GET /files/download_folder(.php)
registerBoth(
  router,
  'get',
  '/download_folder',
  asyncHandler(async (req, res) => {
    const folderId = req.query.folderId;
    if (!folderId) return res.status(400).json({ message: 'Folder ID is required' });

    const rootRes = await query('SELECT FileName FROM Files WHERE Id = ?', [folderId]);
    const rootRow = rootRes.recordset?.[0];
    if (!rootRow) return res.status(404).json({ message: 'Folder not found' });

    const rootFolderName = String(rootRow.FileName || 'folder');

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${rootFolderName.replace(/"/g, '')}.zip"`);

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', (err) => {
      if (!res.headersSent) res.status(500).json({ message: err.message });
      else res.end();
    });
    archive.pipe(res);

    const addFolder = async (parentId, parentPath) => {
      const childRes = await query(
        'SELECT CAST(Id AS NVARCHAR(36)) as Id, FileName, FilePath, IsFolder FROM Files WHERE ParentId = ? AND IsDeleted = 0',
        [parentId]
      );
      for (const row of childRes.recordset || []) {
        const currentPath = `${parentPath}/${row.FileName}`;
        if (row.IsFolder) {
          archive.append(Buffer.alloc(0), { name: `${currentPath}/` });
          await addFolder(row.Id, currentPath);
        } else {
          const fullPath = resolveUploadPath(row.FilePath);
          if (fullPath && fs.existsSync(fullPath)) {
            archive.file(fullPath, { name: currentPath });
          }
        }
      }
    };

    await addFolder(folderId, rootFolderName);
    await archive.finalize();
  })
);

// GET /files/breadcrumbs(.php)
registerBoth(
  router,
  'get',
  '/breadcrumbs',
  asyncHandler(async (req, res) => {
    const folderId = normalizeNullableGuid(req.query.folderId);
    if (!folderId) return res.json([]);

    const result = await query(
      `WITH PathCTE AS (
          SELECT Id, FileName, ParentId, OwnerId, 0 AS Level
          FROM Files WHERE Id = ?
          UNION ALL
          SELECT f.Id, f.FileName, f.ParentId, f.OwnerId, p.Level + 1
          FROM Files f
          INNER JOIN PathCTE p ON f.Id = p.ParentId
       )
       SELECT CAST(Id AS NVARCHAR(36)) as Id, FileName as Name, OwnerId
       FROM PathCTE
       ORDER BY Level DESC`,
      [folderId]
    );

    return res.json(
      (result.recordset || []).map((r) => ({
        id: r.Id,
        name: r.Name,
        ownerId: r.OwnerId
      }))
    );
  })
);

// GET /files/search(.php)
registerBoth(
  router,
  'get',
  '/search',
  asyncHandler(async (req, res) => {
    const userId = req.query.userId;
    if (!userId) return res.status(400).json({ message: 'Missing userId.' });

    const q = String(req.query.query || '');
    if (q.length < 1) return res.json([]);

    const page = Math.max(1, safeInt(req.query.page, 1));
    const limit = Math.max(1, Math.min(200, safeInt(req.query.limit, 15)));
    const offset = (page - 1) * limit;
    const searchTerm = `%${q}%`;

    const result = await query(
      `WITH MatchedFiles AS (
          SELECT CAST(f.Id AS NVARCHAR(36)) as Id, f.Id as RawId, f.FileName, f.FilePath, f.IsFolder, f.FileSize,
                 f.UploadDate, f.OwnerId, CAST(f.ParentId AS NVARCHAR(36)) as ParentId, f.ParentId as RawParentId,
                 f.IsLocked, f.LockedByUserId, f.LockedOn
          FROM Files f
          WHERE (f.OwnerId = ? OR EXISTS (SELECT 1 FROM GenericShares fs WHERE fs.FileId = f.Id AND fs.SharedWithUserId = ?))
            AND f.FileName LIKE ?
            AND f.IsDeleted = 0
       ),
       PagedMatches AS (
          SELECT * FROM MatchedFiles
          ORDER BY IsFolder DESC, FileName ASC
          OFFSET ? ROWS FETCH NEXT ? ROWS ONLY
       ),
       PathHierarchy AS (
          SELECT pm.RawId as TargetFileId, f.Id as AncestorId, f.FileName as AncestorName, f.ParentId as AncestorParentId, 1 as Level
          FROM PagedMatches pm
          JOIN Files f ON pm.RawParentId = f.Id
          UNION ALL
          SELECT ph.TargetFileId, f.Id, f.FileName, f.ParentId, ph.Level + 1
          FROM Files f
          JOIN PathHierarchy ph ON f.Id = ph.AncestorParentId
       )
       SELECT pm.Id, pm.FileName, pm.FilePath, pm.IsFolder, pm.FileSize, pm.UploadDate, pm.OwnerId, pm.ParentId,
              pm.IsLocked, pm.LockedByUserId, pm.LockedOn,
              u.Username as OwnerName,
              CASE WHEN pm.OwnerId = ? THEN 'Owner' ELSE 'Read' END as AccessType,
              lu.Username as LockedByUserName,
              CASE WHEN sf.Id IS NOT NULL THEN 1 ELSE 0 END as IsStarred,
              ISNULL('Home' + COALESCE(
                (
                  SELECT ' > ' + AncestorName
                  FROM PathHierarchy ph
                  WHERE ph.TargetFileId = pm.RawId
                  ORDER BY Level DESC
                  FOR XML PATH(''), TYPE
                ).value('.', 'NVARCHAR(MAX)'),
                ''
              ), 'Home') + ' > ' + pm.FileName as LogicalPath
       FROM PagedMatches pm
       JOIN Users u ON pm.OwnerId = u.Id
       LEFT JOIN Users lu ON pm.LockedByUserId = lu.Id
       LEFT JOIN StarredFiles sf ON pm.RawId = sf.FileId AND sf.UserId = ?
       ORDER BY pm.IsFolder DESC, pm.FileName ASC`,
      [userId, userId, searchTerm, offset, limit, userId, userId]
    );

    const base = apiBaseUrl(req);
    const files = (result.recordset || []).map((row) => ({
      id: row.Id,
      name: row.FileName,
      type: row.IsFolder ? 'folder' : 'file',
      size: row.FileSize,
      lastModified: formatDateTime(row.UploadDate),
      ownerId: row.OwnerId,
      ownerName: row.OwnerName,
      parentId: row.ParentId,
      accessType: row.AccessType,
      url: `${base}/files/download.php?id=${row.Id}`,
      isStarred: Boolean(row.IsStarred),
      isLocked: Boolean(row.IsLocked),
      lockedByUserId: row.LockedByUserId ?? null,
      lockedByUserName: row.LockedByUserName ?? null,
      lockedOn: formatDateTime(row.LockedOn),
      path: row.LogicalPath
    }));
    return res.json(files);
  })
);

// POST /files/rename(.php)
registerBoth(
  router,
  'post',
  '/rename',
  asyncHandler(async (req, res) => {
    const { id, ownerId, name } = req.body || {};
    if (!id || ownerId === undefined || !name) {
      return res.status(400).json({ message: 'Missing required fields.' });
    }

    const ok = await hasFolderAccess(id, ownerId, true);
    if (!ok) {
      return res.status(403).json({ message: 'Permission denied or file not found.' });
    }

    const curRes = await query(
      'SELECT CAST(ParentId AS NVARCHAR(36)) as ParentId, IsFolder FROM Files WHERE Id = ?',
      [id]
    );
    const currentFile = curRes.recordset?.[0];
    const parentId = currentFile?.ParentId || null;

    const dupSql = parentId
      ? 'SELECT Id FROM Files WHERE FileName = ? AND ParentId = ? AND Id != ? AND IsDeleted = 0'
      : 'SELECT Id FROM Files WHERE FileName = ? AND ParentId IS NULL AND OwnerId = ? AND Id != ? AND IsDeleted = 0';
    const dupParams = parentId ? [name, parentId, id] : [name, ownerId, id];
    const dupRes = await query(dupSql, dupParams);
    if (dupRes.recordset?.length > 0) {
      return res.status(409).json({ message: 'A file or folder with this name already exists.' });
    }

    await query('UPDATE Files SET FileName = ? WHERE Id = ?', [name, id]);

    const itemType = currentFile?.IsFolder ? 'Folder' : 'File';
    await logUserActivity(
      ownerId,
      'Files',
      `Rename ${itemType}`,
      name,
      id,
      `Renamed ${itemType} to '${name}'`,
      null,
      null,
      req
    );

    return res.json({
      id,
      name,
      parentId,
      ownerId,
      message: 'Renamed successfully.'
    });
  })
);

// POST /files/move(.php)
registerBoth(
  router,
  'post',
  '/move',
  asyncHandler(async (req, res) => {
    const { id, userId } = req.body || {};
    if (!id || userId === undefined) {
      return res.status(400).json({ message: 'Missing required fields (id, userId).' });
    }
    const targetFolderId = normalizeNullableGuid(req.body?.targetFolderId);

    const checkRes = await query(
      `WITH Hierarchy AS (
          SELECT Id, ParentId, OwnerId, FileName, IsFolder FROM Files WHERE Id = ? AND IsDeleted = 0
          UNION ALL
          SELECT f.Id, f.ParentId, f.OwnerId, f.FileName, f.IsFolder FROM Files f
          INNER JOIN Hierarchy h ON f.Id = h.ParentId
       )
       SELECT CAST(h.Id AS NVARCHAR(36)) as Id, h.FileName, h.IsFolder, CAST(h.ParentId AS NVARCHAR(36)) as ParentId,
              (SELECT COUNT(*) FROM Hierarchy h2
               LEFT JOIN GenericShares gs ON h2.Id = gs.FileId
               WHERE h2.OwnerId = ? OR gs.SharedWithUserId = ?) as hasAccess
       FROM Hierarchy h
       WHERE h.Id = ?`,
      [id, userId, userId, id]
    );
    const item = checkRes.recordset?.[0];
    if (!item || safeInt(item.hasAccess, 0) === 0) {
      return res.status(403).json({ message: 'Permission denied or file not found.' });
    }

    if ((item.ParentId || null) === targetFolderId) {
      return res.status(400).json({ message: 'Item is already in this folder.' });
    }

    if (targetFolderId !== null) {
      if (item.IsFolder) {
        if (String(id).toLowerCase() === String(targetFolderId).toLowerCase()) {
          return res.status(400).json({ message: 'Cannot move a folder into itself.' });
        }

        let currentCheck = targetFolderId;
        let guard = 0;
        while (currentCheck && guard++ < 100) {
          const ancRes = await query(
            'SELECT CAST(ParentId AS NVARCHAR(36)) as ParentId FROM Files WHERE Id = ?',
            [currentCheck]
          );
          const ancParent = ancRes.recordset?.[0]?.ParentId || null;
          if (ancParent && ancParent.toLowerCase() === String(id).toLowerCase()) {
            return res.status(400).json({ message: 'Cannot move a folder into its own subfolder.' });
          }
          currentCheck = ancParent;
        }
      }

      const targetRes = await query(
        `WITH TargetHierarchy AS (
            SELECT Id, ParentId, OwnerId, IsFolder FROM Files WHERE Id = ? AND IsDeleted = 0
            UNION ALL
            SELECT f.Id, f.ParentId, f.OwnerId, f.IsFolder FROM Files f
            INNER JOIN TargetHierarchy th ON f.Id = th.ParentId
         )
         SELECT th.IsFolder,
                (SELECT COUNT(*) FROM TargetHierarchy th2
                 LEFT JOIN GenericShares gs ON th2.Id = gs.FileId
                 WHERE th2.OwnerId = ? OR gs.SharedWithUserId = ?) as hasAccess
         FROM TargetHierarchy th
         WHERE th.Id = ?`,
        [targetFolderId, userId, userId, targetFolderId]
      );
      const target = targetRes.recordset?.[0];
      if (!target || safeInt(target.hasAccess, 0) === 0) {
        return res.status(404).json({ message: 'Target folder not found or no access.' });
      }
      if (!target.IsFolder) {
        return res.status(400).json({ message: 'Target is not a folder.' });
      }
    }

    const dupSql = targetFolderId
      ? 'SELECT Id FROM Files WHERE FileName = ? AND ParentId = ? AND IsDeleted = 0'
      : 'SELECT Id FROM Files WHERE FileName = ? AND ParentId IS NULL AND OwnerId = ? AND IsDeleted = 0';
    const dupParams = targetFolderId ? [item.FileName, targetFolderId] : [item.FileName, userId];
    const dupRes = await query(dupSql, dupParams);
    if (dupRes.recordset?.length > 0) {
      return res.status(409).json({ message: 'An item with this name already exists in the destination.' });
    }

    await query('UPDATE Files SET ParentId = ? WHERE Id = ?', [targetFolderId, id]);
    return res.json({ id, parentId: targetFolderId, message: 'Moved successfully.' });
  })
);

// POST/DELETE /files/delete(.php) (soft delete to trash)
const deleteFileHandler = asyncHandler(async (req, res) => {
  const { id, ownerId } = req.body || {};
  if (!id || ownerId === undefined) {
    return res.status(400).json({ message: 'Missing required fields.' });
  }

  const ok = await hasFolderAccess(id, ownerId, true);
  if (!ok) {
    return res.status(403).json({ message: 'Permission denied or file not found.' });
  }

  await withTransaction(async (tx) => {
    await query('DELETE FROM GenericShares WHERE FileId = ?', [id], tx);
    await query(
      `WITH Descendants AS (
          SELECT Id FROM Files WHERE Id = ?
          UNION ALL
          SELECT f.Id FROM Files f
          INNER JOIN Descendants d ON f.ParentId = d.Id
       )
       UPDATE Files
       SET IsDeleted = 1, DeletedAt = GETDATE(), DeletedByUserId = ?
       WHERE Id IN (SELECT Id FROM Descendants)`,
      [id, ownerId],
      tx
    );
  });

  const fnRes = await query('SELECT FileName, IsFolder FROM Files WHERE Id = ?', [id]);
  const fRow = fnRes.recordset?.[0];
  const fName = fRow?.FileName || `Item #${id}`;
  const isFolder = Boolean(fRow?.IsFolder);

  await logUserActivity(
    ownerId,
    'Files',
    'Move to Trash',
    fName,
    id,
    `Moved ${isFolder ? 'folder' : 'file'} '${fName}' to Trash`,
    null,
    null,
    req
  );

  return res.json({ message: 'Deleted successfully.' });
});
registerBoth(router, 'post', '/delete', deleteFileHandler);
registerBoth(router, 'delete', '/delete', deleteFileHandler);

// POST /files/restore(.php)
registerBoth(
  router,
  'post',
  '/restore',
  asyncHandler(async (req, res) => {
    const { fileId, userId } = req.body || {};
    if (!fileId || userId === undefined) {
      return res.status(400).json({ message: 'Incomplete data.' });
    }
    await query(
      'UPDATE Files SET IsDeleted = 0, DeletedAt = NULL, DeletedByUserId = NULL WHERE Id = ? AND OwnerId = ?',
      [fileId, userId]
    );
    return res.json({ message: 'File restored.' });
  })
);

// POST/DELETE /files/delete_permanent(.php)
const deletePermanentHandler = asyncHandler(async (req, res) => {
  const { fileId, userId } = req.body || {};
  if (!fileId || userId === undefined) {
    return res.status(400).json({ message: 'Incomplete data.' });
  }

  const uRes = await query('SELECT Role FROM Users WHERE Id = ?', [userId]);
  const uRow = uRes.recordset?.[0];
  if (!uRow) {
    return res.status(403).json({ message: 'Unauthorized.' });
  }
  if (String(uRow.Role || '').trim().toLowerCase() !== 'admin') {
    return res.status(403).json({ message: 'Only admins can permanently delete files.' });
  }

  await query('DELETE FROM Files WHERE Id = ?', [fileId]);
  return res.json({ message: 'File permanently deleted.' });
});
registerBoth(router, 'post', '/delete_permanent', deletePermanentHandler);
registerBoth(router, 'delete', '/delete_permanent', deletePermanentHandler);

// GET /files/get_share_details(.php)
registerBoth(
  router,
  'get',
  '/get_share_details',
  asyncHandler(async (req, res) => {
    const fileId = req.query.fileId;
    if (!fileId) return res.status(400).json({ message: 'Missing fileId.' });

    const result = await query('SELECT SharedWithUserId FROM GenericShares WHERE FileId = ?', [fileId]);
    return res.json((result.recordset || []).map((r) => r.SharedWithUserId));
  })
);

// POST /files/share(.php)
registerBoth(
  router,
  'post',
  '/share',
  asyncHandler(async (req, res) => {
    const { fileId, sharedWithUserId, permission, currentUserId } = req.body || {};
    if (!fileId || !sharedWithUserId || !permission) {
      return res.status(400).json({ message: 'Incomplete data.' });
    }

    const chk = await query(
      'SELECT Id FROM GenericShares WHERE FileId = ? AND SharedWithUserId = ?',
      [fileId, sharedWithUserId]
    );
    if (chk.recordset?.length > 0) {
      return res.json({ message: 'File already shared with this user.' });
    }

    await query(
      'INSERT INTO GenericShares (FileId, SharedWithUserId, Permission) VALUES (?, ?, ?)',
      [fileId, sharedWithUserId, permission]
    );
    await query('UPDATE Files SET IsShared = 1 WHERE Id = ?', [fileId]);

    const fRes = await query('SELECT FileName, IsFolder FROM Files WHERE Id = ?', [fileId]);
    const fRow = fRes.recordset?.[0];
    if (fRow) {
      const isFolder = Boolean(fRow.IsFolder);
      const type = isFolder ? 'FolderShare' : 'FileShare';
      const msgType = isFolder ? 'folder' : 'file';
      await createNotification(
        sharedWithUserId,
        `New ${isFolder ? 'Folder' : 'File'} Shared`,
        `A ${msgType} '${fRow.FileName}' has been shared with you.`,
        type,
        fileId
      );
    }

    const uTarget = await query('SELECT Username FROM Users WHERE Id = ?', [sharedWithUserId]);
    const targetName = uTarget.recordset?.[0]?.Username || `User #${sharedWithUserId}`;
    await logUserActivity(
      currentUserId ?? null,
      'Files',
      `Share ${fRow?.IsFolder ? 'Folder' : 'File'}`,
      fRow?.FileName || 'Item',
      fileId,
      `Shared with ${targetName} (Permission: ${permission})`,
      null,
      null,
      req
    );

    return res.status(201).json({ message: 'File shared successfully.' });
  })
);

// POST /files/unshare(.php)
registerBoth(
  router,
  'post',
  '/unshare',
  asyncHandler(async (req, res) => {
    const { fileId, userId } = req.body || {};
    if (!fileId || userId === undefined) {
      return res.status(400).json({ message: 'Incomplete data.' });
    }

    await query('DELETE FROM GenericShares WHERE FileId = ? AND SharedWithUserId = ?', [fileId, userId]);
    const cntRes = await query('SELECT COUNT(*) as ShareCount FROM GenericShares WHERE FileId = ?', [
      fileId
    ]);
    if (safeInt(cntRes.recordset?.[0]?.ShareCount, 0) === 0) {
      await query('UPDATE Files SET IsShared = 0 WHERE Id = ?', [fileId]);
    }
    return res.json({ message: 'Unshared successfully.' });
  })
);

// GET /files/get_versions(.php)
registerBoth(
  router,
  'get',
  '/get_versions',
  asyncHandler(async (req, res) => {
    const fileId = req.query.fileId;
    if (!fileId) return res.status(400).json({ message: 'File ID required.' });

    const result = await query(
      `SELECT v.Id, v.VersionNumber, v.FileName, v.FileSize, v.UploadedAt, u.Username as UploadedByName
       FROM FileVersions v
       LEFT JOIN Users u ON v.UploadedByUserId = u.Id
       WHERE v.FileId = ?
       ORDER BY v.VersionNumber DESC`,
      [fileId]
    );

    return res.json(
      (result.recordset || []).map((row) => ({
        id: row.Id,
        versionNumber: row.VersionNumber,
        fileName: row.FileName,
        fileSize: row.FileSize,
        uploadedAt: formatDateTime(row.UploadedAt),
        uploadedByName: row.UploadedByName
      }))
    );
  })
);

// POST /files/restore_version(.php)
registerBoth(
  router,
  'post',
  '/restore_version',
  asyncHandler(async (req, res) => {
    const { versionId, userId } = req.body || {};
    if (!versionId || userId === undefined) {
      return res.status(400).json({ message: 'Incomplete data.' });
    }

    const vRes = await query('SELECT * FROM FileVersions WHERE Id = ?', [versionId]);
    const vRow = vRes.recordset?.[0];
    if (!vRow) return res.status(404).json({ message: 'Version not found.' });

    const fileId = vRow.FileId;
    const historyFullPath = resolveUploadPath(vRow.FilePath);
    if (!historyFullPath || !fs.existsSync(historyFullPath)) {
      return res.status(500).json({ message: 'Failed to restore physical file.' });
    }

    const curRes = await query('SELECT FilePath, FileName, FileSize FROM Files WHERE Id = ?', [fileId]);
    const curRow = curRes.recordset?.[0];
    if (curRow?.FilePath) {
      const curFullPath = resolveUploadPath(curRow.FilePath);
      if (curFullPath && fs.existsSync(curFullPath)) {
        const maxRes = await query(
          'SELECT MAX(VersionNumber) as MaxVer FROM FileVersions WHERE FileId = ?',
          [fileId]
        );
        const newVer = safeInt(maxRes.recordset?.[0]?.MaxVer, 0) + 1;
        ensureDirSync(env.versionsUploadsDir);
        const archivedName = `${fileId}_v${newVer}_${sanitizeFileName(curRow.FileName)}`;
        const archivedFullPath = path.join(env.versionsUploadsDir, archivedName);
        const archivedDbPath = `../uploads/versions/${archivedName}`;

        fs.renameSync(curFullPath, archivedFullPath);
        await query(
          `INSERT INTO FileVersions (FileId, VersionNumber, FilePath, FileName, FileSize, UploadedByUserId)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [fileId, newVer, archivedDbPath, curRow.FileName, curRow.FileSize, userId]
        );
      }
    }

    ensureDirSync(env.uploadsDir);
    const restoredName = `${Math.floor(Date.now() / 1000)}_restored_${sanitizeFileName(vRow.FileName)}`;
    const newActiveFullPath = path.join(env.uploadsDir, restoredName);
    const newActiveDbPath = `../uploads/${restoredName}`;

    fs.copyFileSync(historyFullPath, newActiveFullPath);
    await query(
      'UPDATE Files SET FilePath = ?, FileName = ?, FileSize = ?, UploadDate = GETDATE() WHERE Id = ?',
      [newActiveDbPath, vRow.FileName, vRow.FileSize, fileId]
    );
    return res.json({ message: 'File restored successfully.' });
  })
);

// POST /files/lock(.php)
registerBoth(
  router,
  'post',
  '/lock',
  asyncHandler(async (req, res) => {
    const { fileId, userId } = req.body || {};
    if (!fileId || userId === undefined) {
      return res.status(400).json({ message: 'Missing fileId or userId.' });
    }

    const chk = await query('SELECT IsLocked, LockedByUserId FROM Files WHERE Id = ?', [fileId]);
    const row = chk.recordset?.[0];
    if (!row) return res.status(404).json({ message: 'File not found.' });

    if (row.IsLocked) {
      if (String(row.LockedByUserId) === String(userId)) {
        return res.json({ message: 'File already locked by you.' });
      }
      const uRes = await query('SELECT Username FROM Users WHERE Id = ?', [row.LockedByUserId]);
      const lockerName = uRes.recordset?.[0]?.Username || 'Unknown';
      return res.status(409).json({ message: `File is currently locked by ${lockerName}` });
    }

    await query(
      'UPDATE Files SET IsLocked = 1, LockedByUserId = ?, LockedOn = GETDATE() WHERE Id = ?',
      [userId, fileId]
    );
    return res.json({ message: 'File locked successfully.' });
  })
);

// POST /files/unlock(.php)
registerBoth(
  router,
  'post',
  '/unlock',
  asyncHandler(async (req, res) => {
    const { fileId, userId } = req.body || {};
    if (!fileId || userId === undefined) {
      return res.status(400).json({ message: 'Missing fileId or userId.' });
    }

    const chk = await query('SELECT IsLocked, LockedByUserId, FileName FROM Files WHERE Id = ?', [fileId]);
    const row = chk.recordset?.[0];
    if (!row) return res.status(404).json({ message: 'File not found.' });
    if (!row.IsLocked) return res.json({ message: 'File is not locked.' });

    const roleRes = await query('SELECT Role FROM Users WHERE Id = ?', [userId]);
    const userRole = String(roleRes.recordset?.[0]?.Role || 'User').toLowerCase();
    if (String(row.LockedByUserId) !== String(userId) && userRole !== 'admin') {
      return res.status(403).json({ message: 'You do not have permission to unlock this file.' });
    }

    await query(
      'UPDATE Files SET IsLocked = 0, LockedByUserId = NULL, LockedOn = NULL WHERE Id = ?',
      [fileId]
    );

    const reqRes = await query(
      'SELECT Id, RequesterUserId FROM UnlockRequests WHERE FileId = ? AND IsFulfilled = 0',
      [fileId]
    );
    const fname = row.FileName || 'Unknown File';
    for (const r of reqRes.recordset || []) {
      await createNotification(
        r.RequesterUserId,
        'File Unlocked',
        `File '${fname}' is now unlocked and available for editing.`,
        'UnlockAlert',
        null,
        fileId,
        '/files',
        userId
      );
      await query('UPDATE UnlockRequests SET IsFulfilled = 1 WHERE Id = ?', [r.Id]);
    }

    return res.json({ message: 'File unlocked successfully.' });
  })
);

// POST /files/toggle_star(.php)
registerBoth(
  router,
  'post',
  '/toggle_star',
  asyncHandler(async (req, res) => {
    const { fileId, userId } = req.body || {};
    if (!fileId || userId === undefined) {
      return res.status(400).json({ message: 'Incomplete data.' });
    }

    const chk = await query('SELECT Id FROM StarredFiles WHERE FileId = ? AND UserId = ?', [
      fileId,
      userId
    ]);
    if (chk.recordset?.length > 0) {
      await query('DELETE FROM StarredFiles WHERE FileId = ? AND UserId = ?', [fileId, userId]);
      return res.json({ message: 'Unstarred', isStarred: false });
    }
    await query('INSERT INTO StarredFiles (FileId, UserId) VALUES (?, ?)', [fileId, userId]);
    return res.json({ message: 'Starred', isStarred: true });
  })
);

// POST /files/save_content(.php)
registerBoth(
  router,
  'post',
  '/save_content',
  asyncHandler(async (req, res) => {
    const { id, ownerId, content } = req.body || {};
    if (!id || ownerId === undefined || content === undefined) {
      return res.status(400).json({ message: 'Missing required fields.' });
    }

    const result = await query('SELECT FilePath FROM Files WHERE Id = ? AND OwnerId = ?', [id, ownerId]);
    const row = result.recordset?.[0];
    if (!row) {
      return res.status(403).json({ message: 'Permission denied or file not found.' });
    }

    const fullPath = resolveUploadPath(row.FilePath);
    if (!fullPath) {
      return res.status(500).json({ message: 'Invalid file path.' });
    }
    ensureDirSync(path.dirname(fullPath));
    fs.writeFileSync(fullPath, String(content), 'utf8');

    await query('UPDATE Files SET UploadDate = GETDATE() WHERE Id = ?', [id]);
    return res.json({ message: 'File saved successfully.' });
  })
);

// GET /files/storage(.php)
registerBoth(
  router,
  'get',
  '/storage',
  asyncHandler(async (req, res) => {
    const userId = safeInt(req.query.userId, 0);
    if (userId <= 0) {
      return res.status(400).json({ success: false, message: 'User ID required' });
    }

    const result = await query(
      'SELECT COALESCE(SUM(CAST(FileSize AS BIGINT)), 0) as totalSize FROM Files WHERE OwnerId = ? AND IsFolder = 0',
      [userId]
    );
    const totalUsedBytes = Number(result.recordset?.[0]?.totalSize || 0);
    const quotaBytes = 2 * 1024 * 1024 * 1024; // 2 GB

    return res.json({
      success: true,
      totalUsedBytes,
      quotaBytes
    });
  })
);

module.exports = router;
