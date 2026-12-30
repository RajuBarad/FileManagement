const express = require('express');
const { query, withTransaction } = require('../config/db');
const { registerBoth, asyncHandler, safeInt, parseJsonSafe } = require('../utils/helpers');
const { ensureUsersFullNameColumn, userDisplayNameSql } = require('../utils/userHelpers');
const { getHeaderUserId } = require('../middleware/auth');
const { logUserActivity } = require('../services/activityLogger');

const router = express.Router();

const ALL_MODULES = [
  {
    moduleKey: 'files',
    moduleName: 'Files & Folders',
    category: 'Core',
    description: 'Browse, upload, share, download, star, move, rename, and delete files',
    availableOperations: [
      { key: 'view', label: 'View / Browse' },
      { key: 'upload', label: 'Upload / New Folder' },
      { key: 'share', label: 'Share' },
      { key: 'download', label: 'Download' },
      { key: 'star', label: 'Add to Starred' },
      { key: 'move', label: 'Move' },
      { key: 'rename', label: 'Rename' },
      { key: 'delete', label: 'Delete' }
    ]
  },
  {
    moduleKey: 'tasks',
    moduleName: 'Tasks Dashboard',
    category: 'Core',
    description: 'Manage tasks, split sub-tasks, comments, status movements, and assignments',
    availableOperations: [
      { key: 'view', label: 'View Tasks' },
      { key: 'add', label: 'Add Task' },
      { key: 'edit', label: 'Edit Task' },
      { key: 'delete', label: 'Delete Task' },
      { key: 'split', label: 'Split (Sub-tasks)' },
      { key: 'comment', label: 'Comments' },
      { key: 'move', label: 'Move / Change Status' }
    ]
  },
  {
    moduleKey: 'followups',
    moduleName: 'Followups Dashboard',
    category: 'Core',
    description: 'View, create, update, and delete client followups',
    availableOperations: [
      { key: 'view', label: 'View Followups' },
      { key: 'add', label: 'Add Followup' },
      { key: 'edit', label: 'Edit Followup' },
      { key: 'delete', label: 'Delete Followup' }
    ]
  },
  {
    moduleKey: 'history',
    moduleName: 'User History / Logs',
    category: 'Core',
    description: 'View audit logs and user activity history across all modules',
    availableOperations: [{ key: 'view', label: 'View Audit Logs' }]
  },
  {
    moduleKey: 'users',
    moduleName: 'User Management / Admin',
    category: 'Core',
    description: 'Manage user accounts, credentials, and module permissions',
    availableOperations: [
      { key: 'view', label: 'View Users' },
      { key: 'add', label: 'Add User' },
      { key: 'edit', label: 'Edit User' },
      { key: 'delete', label: 'Delete User' },
      { key: 'permissions', label: 'Manage Rights' }
    ]
  },
  {
    moduleKey: 'library',
    moduleName: 'Library (Knowledge Base)',
    category: 'Core',
    description:
      'Shared library of Documents, PDFs, Images, and Web Links. Everyone can view and access; management permissions control upload, edit, and delete.',
    availableOperations: [
      { key: 'view', label: 'View / Access' },
      { key: 'add', label: 'Upload / Add Item' },
      { key: 'edit', label: 'Edit Item' },
      { key: 'delete', label: 'Delete Item' }
    ]
  },
  {
    moduleKey: 'master_country',
    moduleName: 'Country Master',
    category: 'Masters',
    description: 'Manage country master records',
    availableOperations: [
      { key: 'view', label: 'View' },
      { key: 'add', label: 'Add' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' }
    ]
  },
  {
    moduleKey: 'master_state',
    moduleName: 'State Master',
    category: 'Masters',
    description: 'Manage state master records',
    availableOperations: [
      { key: 'view', label: 'View' },
      { key: 'add', label: 'Add' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' }
    ]
  },
  {
    moduleKey: 'master_district',
    moduleName: 'District Master',
    category: 'Masters',
    description: 'Manage district master records',
    availableOperations: [
      { key: 'view', label: 'View' },
      { key: 'add', label: 'Add' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' }
    ]
  },
  {
    moduleKey: 'master_taluka',
    moduleName: 'Taluka Master',
    category: 'Masters',
    description: 'Manage taluka master records',
    availableOperations: [
      { key: 'view', label: 'View' },
      { key: 'add', label: 'Add' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' }
    ]
  },
  {
    moduleKey: 'master_village',
    moduleName: 'Village Master',
    category: 'Masters',
    description: 'Manage village master records',
    availableOperations: [
      { key: 'view', label: 'View' },
      { key: 'add', label: 'Add' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' }
    ]
  },
  {
    moduleKey: 'master_channel',
    moduleName: 'Channel Master',
    category: 'Masters',
    description: 'Manage channel master records',
    availableOperations: [
      { key: 'view', label: 'View' },
      { key: 'add', label: 'Add' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' }
    ]
  },
  {
    moduleKey: 'master_followup',
    moduleName: 'Followup Master',
    category: 'Masters',
    description: 'Manage followup master records',
    availableOperations: [
      { key: 'view', label: 'View' },
      { key: 'add', label: 'Add' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' }
    ]
  },
  {
    moduleKey: 'master_scope_of_work',
    moduleName: 'Scope of Work Master',
    category: 'Masters',
    description: 'Manage scope of work master records',
    availableOperations: [
      { key: 'view', label: 'View' },
      { key: 'add', label: 'Add' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' }
    ]
  },
  {
    moduleKey: 'master_client',
    moduleName: 'Client Master',
    category: 'Masters',
    description: 'Manage client master records',
    availableOperations: [
      { key: 'view', label: 'View' },
      { key: 'add', label: 'Add' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' }
    ]
  },
  {
    moduleKey: 'master_application',
    moduleName: 'Task / Application Master',
    category: 'Masters',
    description: 'Manage task/application master records',
    availableOperations: [
      { key: 'view', label: 'View' },
      { key: 'add', label: 'Add' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' }
    ]
  },
  {
    moduleKey: 'master_invoice',
    moduleName: 'Invoice / Bill Master',
    category: 'Masters',
    description: 'Manage professional service bills, expenses, and invoices',
    availableOperations: [
      { key: 'view', label: 'View' },
      { key: 'add', label: 'Add' },
      { key: 'edit', label: 'Edit' },
      { key: 'delete', label: 'Delete' },
      { key: 'print', label: 'Print / Export' }
    ]
  }
];

const STANDARD_KEYS = ALL_MODULES.map((m) => m.moduleKey);

// GET /permissions/get(.php)
registerBoth(
  router,
  'get',
  '/get',
  asyncHandler(async (req, res) => {
    await ensureUsersFullNameColumn();
    const userId = safeInt(req.query.userId, 0);
    if (userId <= 0) {
      return res.status(400).json({ status: 'error', message: 'Valid userId is required.' });
    }

    const displaySql = userDisplayNameSql();
    const uRes = await query(
      `SELECT Id, Username, ${displaySql} as DisplayName, Role FROM Users WHERE Id = ?`,
      [userId]
    );
    const targetUser = uRes.recordset?.[0];
    if (!targetUser) {
      return res.status(404).json({ status: 'error', message: 'User not found.' });
    }

    const isAdmin = String(targetUser.Role || '').toLowerCase() === 'admin';
    const permRes = await query(
      'SELECT ModuleKey, CanView, CanAdd, CanUpdate, CanDelete, Operations FROM UserPermissions WHERE UserId = ?',
      [userId]
    );

    const savedPerms = {};
    for (const row of permRes.recordset || []) {
      const ops = row.Operations && row.Operations !== '{}' ? parseJsonSafe(row.Operations, {}) : {};
      savedPerms[row.ModuleKey] = {
        canView: Boolean(row.CanView),
        canAdd: Boolean(row.CanAdd),
        canUpdate: Boolean(row.CanUpdate),
        canDelete: Boolean(row.CanDelete),
        operations: ops && typeof ops === 'object' ? ops : {}
      };
    }

    const result = ALL_MODULES.map((mod) => {
      const key = mod.moduleKey;
      const opsState = {};
      let canView = false;
      let canAdd = false;
      let canUpdate = false;
      let canDelete = false;

      if (savedPerms[key]) {
        const saved = savedPerms[key];
        canView = saved.canView;
        canAdd = saved.canAdd;
        canUpdate = saved.canUpdate;
        canDelete = saved.canDelete;

        for (const op of mod.availableOperations) {
          const opKey = op.key;
          if (Object.prototype.hasOwnProperty.call(saved.operations, opKey)) {
            opsState[opKey] = Boolean(saved.operations[opKey]);
          } else if (opKey === 'view') {
            opsState[opKey] = canView;
          } else if (['add', 'upload', 'split'].includes(opKey)) {
            opsState[opKey] = canAdd;
          } else if (['edit', 'update', 'rename', 'move', 'permissions'].includes(opKey)) {
            opsState[opKey] = canUpdate;
          } else if (opKey === 'delete') {
            opsState[opKey] = canDelete;
          } else {
            opsState[opKey] = canView;
          }
        }
      } else {
        const defaultFlag = isAdmin || ['files', 'tasks', 'followups'].includes(key);
        canView = defaultFlag;
        canAdd = defaultFlag;
        canUpdate = defaultFlag;
        canDelete = defaultFlag;
        for (const op of mod.availableOperations) {
          opsState[op.key] = defaultFlag;
        }
      }

      return {
        moduleKey: key,
        moduleName: mod.moduleName,
        category: mod.category,
        description: mod.description,
        availableOperations: mod.availableOperations,
        operations: opsState,
        canView,
        canAdd,
        canUpdate,
        canDelete
      };
    });

    return res.json({
      status: 'success',
      user: {
        id: targetUser.Id,
        name: targetUser.DisplayName,
        email: targetUser.Username,
        role: targetUser.Role,
        isAdmin
      },
      permissions: result
    });
  })
);

// GET /permissions/my_permissions(.php)
registerBoth(
  router,
  'get',
  '/my_permissions',
  asyncHandler(async (req, res) => {
    let userId = getHeaderUserId(req);
    if (userId <= 0 && req.query.userId) userId = safeInt(req.query.userId, 0);
    if (userId <= 0) {
      return res.status(401).json({ status: 'error', message: 'Unauthorized. User ID not provided.' });
    }

    const uRes = await query('SELECT Id, Username, Role FROM Users WHERE Id = ?', [userId]);
    const user = uRes.recordset?.[0];
    if (!user) {
      return res.status(404).json({ status: 'error', message: 'User not found.' });
    }

    const isAdmin = String(user.Role || '').toLowerCase() === 'admin';
    const permissionsMap = {};

    if (isAdmin) {
      for (const key of STANDARD_KEYS) {
        permissionsMap[key] = {
          canView: true,
          canAdd: true,
          canUpdate: true,
          canDelete: true,
          view: true,
          add: true,
          upload: true,
          edit: true,
          update: true,
          delete: true,
          share: true,
          download: true,
          star: true,
          move: true,
          rename: true,
          split: true,
          comment: true,
          permissions: true
        };
      }
    } else {
      const permRes = await query(
        'SELECT ModuleKey, CanView, CanAdd, CanUpdate, CanDelete, Operations FROM UserPermissions WHERE UserId = ?',
        [userId]
      );
      let hasCustom = false;
      for (const row of permRes.recordset || []) {
        hasCustom = true;
        const canV = Boolean(row.CanView);
        const canA = Boolean(row.CanAdd);
        const canU = Boolean(row.CanUpdate);
        const canD = Boolean(row.CanDelete);
        const modMap = {
          canView: canV,
          canAdd: canA,
          canUpdate: canU,
          canDelete: canD,
          view: canV,
          add: canA,
          edit: canU,
          delete: canD
        };
        if (row.Operations && row.Operations !== '{}') {
          const decoded = parseJsonSafe(row.Operations, null);
          if (decoded && typeof decoded === 'object') {
            for (const [k, v] of Object.entries(decoded)) {
              modMap[k] = Boolean(v);
            }
          }
        }
        permissionsMap[row.ModuleKey] = modMap;
      }

      for (const key of STANDARD_KEYS) {
        if (!permissionsMap[key]) {
          if (key === 'library') {
            permissionsMap[key] = {
              canView: true,
              canAdd: true,
              canUpdate: true,
              canDelete: true,
              view: true,
              add: true,
              upload: true,
              edit: true,
              delete: true
            };
          } else {
            const defaultVal = !hasCustom && ['files', 'tasks', 'followups'].includes(key);
            permissionsMap[key] = {
              canView: defaultVal,
              canAdd: defaultVal,
              canUpdate: defaultVal,
              canDelete: defaultVal,
              view: defaultVal,
              add: defaultVal,
              upload: defaultVal,
              edit: defaultVal,
              delete: defaultVal,
              share: defaultVal,
              download: defaultVal,
              star: defaultVal,
              move: defaultVal,
              rename: defaultVal,
              split: defaultVal,
              comment: defaultVal,
              permissions: false
            };
          }
        } else if (key === 'library' && permissionsMap[key].canView === undefined) {
          permissionsMap[key].canView = true;
          permissionsMap[key].view = true;
        }
      }
    }

    return res.json({
      status: 'success',
      userId,
      isAdmin,
      permissions: permissionsMap
    });
  })
);

// POST /permissions/save(.php)
registerBoth(
  router,
  'post',
  '/save',
  asyncHandler(async (req, res) => {
    const requestUserId = getHeaderUserId(req);
    if (requestUserId > 0) {
      const authRes = await query('SELECT Username, Role FROM Users WHERE Id = ?', [requestUserId]);
      const authUser = authRes.recordset?.[0];
      if (authUser && String(authUser.Role || '').toLowerCase() !== 'admin') {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied. Only administrators can configure user rights.'
        });
      }
    }

    const data = req.body;
    if (!data || data.userId === undefined || !Array.isArray(data.permissions)) {
      return res.status(400).json({
        status: 'error',
        message: "Invalid payload. 'userId' and 'permissions' array are required."
      });
    }

    const targetUserId = safeInt(data.userId, 0);
    if (targetUserId <= 0) {
      return res.status(400).json({ status: 'error', message: 'Invalid target userId.' });
    }

    const uRes = await query('SELECT Id, Username, Role FROM Users WHERE Id = ?', [targetUserId]);
    const targetUser = uRes.recordset?.[0];
    if (!targetUser) {
      return res.status(404).json({ status: 'error', message: 'Target user not found.' });
    }

    let count = 0;
    await withTransaction(async (tx) => {
      await query('DELETE FROM UserPermissions WHERE UserId = ?', [targetUserId], tx);

      for (const p of data.permissions) {
        const moduleKey = String(p?.moduleKey || '').trim();
        if (!moduleKey) continue;

        let ops = {};
        let canView = 0;
        let canAdd = 0;
        let canUpdate = 0;
        let canDelete = 0;

        if (p.operations && typeof p.operations === 'object' && !Array.isArray(p.operations)) {
          for (const [k, v] of Object.entries(p.operations)) {
            ops[k] = Boolean(v);
          }
          canView = ops.view ? 1 : 0;
          canAdd = ops.add || ops.upload ? 1 : 0;
          canUpdate = ops.edit || ops.update || ops.rename || ops.move ? 1 : 0;
          canDelete = ops.delete ? 1 : 0;
        } else {
          canView = p.canView ? 1 : 0;
          canAdd = p.canAdd ? 1 : 0;
          canUpdate = p.canUpdate ? 1 : 0;
          canDelete = p.canDelete ? 1 : 0;
          ops = {
            view: Boolean(canView),
            add: Boolean(canAdd),
            edit: Boolean(canUpdate),
            delete: Boolean(canDelete)
          };
        }

        await query(
          `INSERT INTO UserPermissions (UserId, ModuleKey, CanView, CanAdd, CanUpdate, CanDelete, Operations, UpdatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, GETDATE())`,
          [targetUserId, moduleKey, canView, canAdd, canUpdate, canDelete, JSON.stringify(ops)],
          tx
        );
        count++;
      }
    });

    await logUserActivity(
      requestUserId || null,
      'Users',
      'Update Permissions',
      'User',
      String(targetUserId),
      `Permissions updated for user: ${targetUser.Username} (${count} modules configured with granular operations)`,
      null,
      null,
      req
    );

    return res.json({
      status: 'success',
      message: `Permissions saved successfully (${count} modules updated).`,
      userId: targetUserId,
      modulesUpdated: count
    });
  })
);

module.exports = router;
