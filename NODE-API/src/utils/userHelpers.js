const { query } = require('../config/db');

let fullNameChecked = false;

async function ensureUsersFullNameColumn() {
  if (fullNameChecked) return;
  try {
    await query(`
      IF COL_LENGTH('Users', 'FullName') IS NULL
      BEGIN
          ALTER TABLE Users ADD FullName NVARCHAR(150) NULL;
      END
    `);
    fullNameChecked = true;
  } catch (_) {
    // Non-fatal; schema already has FullName in production
    fullNameChecked = true;
  }
}

function userDisplayNameSql(alias = '') {
  const prefix = alias ? `${alias}.` : '';
  return `COALESCE(NULLIF(LTRIM(RTRIM(${prefix}FullName)), ''), ${prefix}Username)`;
}

function normalizeParentUserId(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s || s.toLowerCase() === 'null') return null;
  return s;
}

function buildUserHierarchyTree(items = []) {
  const byId = new Map();
  const childrenMap = new Map();

  for (const rawItem of items) {
    const id = String(rawItem.id);
    let parentId = normalizeParentUserId(rawItem.parentUserId);
    if (parentId === id) parentId = null;
    byId.set(id, { ...rawItem, id, parentUserId: parentId });
  }

  const roots = [];
  for (const [id, item] of byId.entries()) {
    const parentId = item.parentUserId;
    if (parentId !== null && byId.has(parentId)) {
      if (!childrenMap.has(parentId)) childrenMap.set(parentId, []);
      childrenMap.get(parentId).push(id);
    } else {
      roots.push(id);
    }
  }

  const sortByName = (aId, bId) =>
    String(byId.get(aId)?.name || '').localeCompare(String(byId.get(bId)?.name || ''), undefined, {
      sensitivity: 'base'
    });

  roots.sort(sortByName);
  for (const childIds of childrenMap.values()) {
    childIds.sort(sortByName);
  }

  const ordered = [];
  const visited = new Set();

  const walk = (id, level) => {
    if (visited.has(id) || !byId.has(id)) return;
    visited.add(id);
    const node = byId.get(id);
    const children = childrenMap.get(id) || [];
    ordered.push({
      ...node,
      level,
      hasChildren: children.length > 0,
      directChildrenCount: children.length
    });
    for (const childId of children) {
      walk(childId, level + 1);
    }
  };

  for (const rootId of roots) {
    walk(rootId, 0);
  }

  // Fallback for detached cycle nodes so no user is hidden
  for (const id of byId.keys()) {
    if (!visited.has(id)) walk(id, 0);
  }

  return ordered;
}

async function getUserDescendantIds(rootUserId) {
  const rootId = String(rootUserId || '').trim();
  if (!rootId) return [];

  const res = await query(
    'SELECT CAST(Id AS NVARCHAR(36)) as Id, CAST(ParentUserId AS NVARCHAR(36)) as ParentUserId FROM Users'
  );
  const childrenByParent = new Map();

  for (const row of res.recordset || []) {
    const id = String(row.Id).trim();
    const parentId = normalizeParentUserId(row.ParentUserId);
    if (parentId !== null && parentId !== id) {
      if (!childrenByParent.has(parentId)) childrenByParent.set(parentId, []);
      childrenByParent.get(parentId).push(id);
    }
  }

  const descendants = [];
  const visited = new Set([rootId]);
  const queue = [rootId];

  while (queue.length > 0) {
    const current = queue.shift();
    const kids = childrenByParent.get(current) || [];
    for (const childId of kids) {
      if (!visited.has(childId)) {
        visited.add(childId);
        descendants.push(childId);
        queue.push(childId);
      }
    }
  }

  return descendants;
}

module.exports = {
  ensureUsersFullNameColumn,
  userDisplayNameSql,
  normalizeParentUserId,
  buildUserHierarchyTree,
  getUserDescendantIds
};
