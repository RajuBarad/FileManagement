const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const env = require('../config/env');
const { query } = require('../config/db');
const {
  registerBoth,
  asyncHandler,
  formatDateTime,
  ensureDirSync,
  sanitizeFileName,
  resolveUploadPath,
  parseJsonSafe,
  safeInt
} = require('../utils/helpers');

const router = express.Router();

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp']);
const DOC_EXTS = new Set(['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf', 'odt']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureDirSync(env.libraryUploadsDir);
    cb(null, env.libraryUploadsDir);
  },
  filename: (_req, file, cb) => {
    const safeName = sanitizeFileName(file.originalname);
    const unique = `${Math.floor(Date.now() / 1000)}_${crypto.randomBytes(6).toString('hex')}_${safeName}`;
    cb(null, unique);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: env.maxUploadBytes }
});

// GET /library/list(.php)
registerBoth(
  router,
  'get',
  '/list',
  asyncHandler(async (req, res) => {
    const search = String(req.query.search || '').trim();
    const type = String(req.query.type || 'all').trim();
    const category = String(req.query.category || '').trim();

    const where = [];
    const params = [];

    if (type && type !== 'all') {
      where.push('LOWER(ItemType) = LOWER(?)');
      params.push(type);
    }
    if (category && category !== 'all') {
      where.push('LOWER(LTRIM(RTRIM(Category))) = LOWER(LTRIM(RTRIM(?)))');
      params.push(category);
    }
    if (search) {
      where.push(
        '(Title LIKE ? OR Description LIKE ? OR Tags LIKE ? OR FileName LIKE ? OR ExternalUrl LIKE ? OR UploadedByName LIKE ?)'
      );
      const like = `%${search}%`;
      params.push(like, like, like, like, like, like);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const result = await query(
      `SELECT Id, Title, Description, ItemType, Category, FilePath, FileName, FileSize,
              FileExtension, FilesJson, ExternalUrl, Tags, IsPinned, UploadedByUserId, UploadedByName,
              CreatedAt, UpdatedAt
       FROM LibraryItems
       ${whereSql}
       ORDER BY IsPinned DESC, CreatedAt DESC`,
      params
    );

    const items = (result.recordset || []).map((row) => {
      let files = [];
      if (row.FilesJson) {
        const decoded = parseJsonSafe(row.FilesJson, []);
        if (Array.isArray(decoded)) files = decoded;
      }
      if (files.length === 0 && row.FilePath) {
        files.push({
          fileName: row.FileName || path.basename(row.FilePath),
          filePath: row.FilePath,
          fileSize: row.FileSize !== null && row.FileSize !== undefined ? safeInt(row.FileSize) : null,
          fileExtension: row.FileExtension,
          itemType: row.ItemType
        });
      }

      return {
        id: safeInt(row.Id),
        title: row.Title,
        description: row.Description,
        itemType: row.ItemType,
        category: row.Category || 'General',
        filePath: row.FilePath,
        fileName: row.FileName,
        fileSize: row.FileSize !== null && row.FileSize !== undefined ? safeInt(row.FileSize) : null,
        fileExtension: row.FileExtension,
        files,
        filesCount: files.length,
        externalUrl: row.ExternalUrl,
        tags: row.Tags,
        isPinned: Boolean(row.IsPinned),
        uploadedByUserId:
          row.UploadedByUserId !== null && row.UploadedByUserId !== undefined
            ? safeInt(row.UploadedByUserId)
            : null,
        uploadedByName: row.UploadedByName,
        createdAt: formatDateTime(row.CreatedAt),
        updatedAt: formatDateTime(row.UpdatedAt)
      };
    });

    const countsRes = await query(`
      SELECT
        COUNT(*) as totalCount,
        SUM(CASE WHEN ItemType = 'pdf' THEN 1 ELSE 0 END) as pdfCount,
        SUM(CASE WHEN ItemType = 'doc' THEN 1 ELSE 0 END) as docCount,
        SUM(CASE WHEN ItemType = 'image' THEN 1 ELSE 0 END) as imageCount,
        SUM(CASE WHEN ItemType = 'link' THEN 1 ELSE 0 END) as linkCount
      FROM LibraryItems
    `);
    const cRow = countsRes.recordset?.[0] || {};
    const stats = {
      total: safeInt(cRow.totalCount, 0),
      pdf: safeInt(cRow.pdfCount, 0),
      doc: safeInt(cRow.docCount, 0),
      image: safeInt(cRow.imageCount, 0),
      link: safeInt(cRow.linkCount, 0)
    };

    const catRes = await query(
      "SELECT DISTINCT Category FROM LibraryItems WHERE Category IS NOT NULL AND LTRIM(RTRIM(Category)) != '' ORDER BY Category ASC"
    );
    const categories = (catRes.recordset || [])
      .map((r) => r.Category)
      .filter((c) => c && String(c).trim() !== '');

    return res.json({ status: 'success', stats, categories, data: items });
  })
);

// POST /library/upload(.php)
registerBoth(
  router,
  'post',
  '/upload',
  upload.any(),
  asyncHandler(async (req, res) => {
    const uploadedFiles = Array.isArray(req.files) ? req.files : [];
    if (uploadedFiles.length === 0) {
      return res.status(400).json({ status: 'error', message: 'No valid files received for upload.' });
    }

    const customTitle = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim() || null;
    const category = String(req.body?.category || '').trim() || 'General';
    const tags = String(req.body?.tags || '').trim() || null;
    const userId = req.body?.userId ? safeInt(req.body.userId, 0) || null : null;
    const userName = String(req.body?.userName || '').trim() || null;

    const savedAttachments = [];
    let totalSize = 0;
    const typeCounts = { pdf: 0, image: 0, doc: 0 };

    for (const file of uploadedFiles) {
      const rawName = file.originalname;
      const ext = path.extname(rawName).replace(/^\./, '').toLowerCase();
      let fileType = 'doc';
      if (ext === 'pdf') fileType = 'pdf';
      else if (IMAGE_EXTS.has(ext)) fileType = 'image';
      else if (DOC_EXTS.has(ext)) fileType = 'doc';
      typeCounts[fileType]++;

      totalSize += file.size || 0;
      savedAttachments.push({
        fileName: rawName,
        filePath: `uploads/library/${file.filename}`,
        fileSize: file.size || 0,
        fileExtension: ext,
        itemType: fileType
      });
    }

    const primaryFile = savedAttachments[0];
    let overallItemType = primaryFile.itemType;
    if (typeCounts.pdf > 0 && typeCounts.image === 0 && typeCounts.doc === 0) overallItemType = 'pdf';
    else if (typeCounts.image > 0 && typeCounts.pdf === 0 && typeCounts.doc === 0) overallItemType = 'image';
    else if (typeCounts.doc > 0 && typeCounts.pdf === 0 && typeCounts.image === 0) overallItemType = 'doc';

    const finalTitle =
      customTitle ||
      path
        .basename(primaryFile.fileName, path.extname(primaryFile.fileName))
        .replace(/[_-]/g, ' ');

    try {
      await query(
        `INSERT INTO LibraryItems (
          Title, Description, ItemType, Category, FilePath, FileName, FileSize,
          FileExtension, FilesJson, Tags, UploadedByUserId, UploadedByName, CreatedAt, UpdatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, GETDATE(), GETDATE())`,
        [
          finalTitle,
          description,
          overallItemType,
          category,
          primaryFile.filePath,
          primaryFile.fileName,
          totalSize,
          primaryFile.fileExtension,
          JSON.stringify(savedAttachments),
          tags,
          userId,
          userName
        ]
      );
    } catch (err) {
      for (const f of uploadedFiles) {
        try {
          if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
        } catch (_) {
          // ignore
        }
      }
      throw err;
    }

    return res.status(201).json({
      status: 'success',
      message: `${savedAttachments.length} file(s) saved in 1 unified library resource.`,
      uploadedCount: savedAttachments.length,
      fileCount: savedAttachments.length
    });
  })
);

// POST /library/create_link(.php)
registerBoth(
  router,
  'post',
  '/create_link',
  asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.title || !data.externalUrl) {
      return res.status(400).json({ status: 'error', message: 'Title and Web Link URL are required.' });
    }

    const title = String(data.title).trim();
    let url = String(data.externalUrl).trim();
    if (!/^(?:f|ht)tps?:\/\//i.test(url)) url = `https://${url}`;

    const description = data.description ? String(data.description).trim() || null : null;
    const category = data.category ? String(data.category).trim() || 'Web Links' : 'Web Links';
    const tags = data.tags ? String(data.tags).trim() || null : null;
    const userId = data.userId ? safeInt(data.userId, 0) || null : null;
    const userName = data.userName ? String(data.userName).trim() || null : null;

    await query(
      `INSERT INTO LibraryItems (
        Title, Description, ItemType, Category, ExternalUrl, Tags,
        UploadedByUserId, UploadedByName, CreatedAt, UpdatedAt
      ) VALUES (?, ?, 'link', ?, ?, ?, ?, ?, GETDATE(), GETDATE())`,
      [title, description, category, url, tags, userId, userName]
    );

    return res.status(201).json({
      status: 'success',
      message: 'Web resource link added to library successfully.'
    });
  })
);

// POST/PUT /library/update(.php)
const updateHandler = asyncHandler(async (req, res) => {
  const data = req.body || {};
  if (!data.id || !data.title) {
    return res.status(400).json({ status: 'error', message: 'Item ID and Title are required.' });
  }

  const id = safeInt(data.id);
  const title = String(data.title).trim();
  const description = data.description ? String(data.description).trim() || null : null;
  const category = data.category ? String(data.category).trim() || 'General' : 'General';
  const tags = data.tags ? String(data.tags).trim() || null : null;

  let url = null;
  if (data.externalUrl !== undefined && String(data.externalUrl).trim() !== '') {
    url = String(data.externalUrl).trim();
    if (!/^(?:f|ht)tps?:\/\//i.test(url)) url = `https://${url}`;
  }

  await query(
    `UPDATE LibraryItems SET
       Title = ?,
       Description = ?,
       Category = ?,
       Tags = ?,
       ExternalUrl = COALESCE(?, ExternalUrl),
       UpdatedAt = GETDATE()
     WHERE Id = ?`,
    [title, description, category, tags, url, id]
  );

  return res.json({ status: 'success', message: 'Library item updated successfully.' });
});
registerBoth(router, 'post', '/update', updateHandler);
registerBoth(router, 'put', '/update', updateHandler);

// POST/DELETE /library/delete(.php)
const deleteHandler = asyncHandler(async (req, res) => {
  const id = safeInt(req.body?.id ?? req.query?.id, 0);
  if (id <= 0) {
    return res.status(400).json({ status: 'error', message: 'Valid item ID is required.' });
  }

  const getRes = await query('SELECT FilePath, FilesJson FROM LibraryItems WHERE Id = ?', [id]);
  const row = getRes.recordset?.[0];
  if (row) {
    const toRemove = [];
    if (row.FilePath) toRemove.push(row.FilePath);
    if (row.FilesJson) {
      const attachments = parseJsonSafe(row.FilesJson, []);
      if (Array.isArray(attachments)) {
        for (const att of attachments) {
          if (att?.filePath) toRemove.push(att.filePath);
        }
      }
    }
    for (const relPath of toRemove) {
      const resolved = resolveUploadPath(relPath);
      if (resolved && fs.existsSync(resolved)) {
        try {
          fs.unlinkSync(resolved);
        } catch (_) {
          // ignore
        }
      }
    }
  }

  await query('DELETE FROM LibraryItems WHERE Id = ?', [id]);
  return res.json({ status: 'success', message: 'Library item deleted successfully.' });
});
registerBoth(router, 'post', '/delete', deleteHandler);
registerBoth(router, 'delete', '/delete', deleteHandler);

// POST /library/toggle_pin(.php)
registerBoth(
  router,
  'post',
  '/toggle_pin',
  asyncHandler(async (req, res) => {
    const id = safeInt(req.body?.id, 0);
    if (id <= 0) {
      return res.status(400).json({ status: 'error', message: 'Valid item ID is required.' });
    }

    await query(
      'UPDATE LibraryItems SET IsPinned = CASE WHEN IsPinned = 1 THEN 0 ELSE 1 END, UpdatedAt = GETDATE() WHERE Id = ?',
      [id]
    );
    const chk = await query('SELECT IsPinned FROM LibraryItems WHERE Id = ?', [id]);
    const isPinned = Boolean(chk.recordset?.[0]?.IsPinned);

    return res.json({
      status: 'success',
      isPinned,
      message: isPinned ? 'Item pinned to top' : 'Item unpinned'
    });
  })
);

module.exports = router;
