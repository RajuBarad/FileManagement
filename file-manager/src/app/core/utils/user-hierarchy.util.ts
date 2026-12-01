export interface HierarchyNode {
  id: string;
  name: string;
  parentUserId?: string | null;
  level?: number;
}

/**
 * Orders a flat list of user-like records into a depth-first hierarchy tree
 * with a `level` property (0 for top-level roots) while guarding against cycles.
 */
export function buildUserHierarchyTree<T extends HierarchyNode>(items: T[]): (T & { level: number })[] {
  if (!items || items.length === 0) return [];

  const byId = new Map<string, T>();
  const childrenMap = new Map<string, string[]>();

  for (const item of items) {
    const id = String(item.id);
    const pId = item.parentUserId && String(item.parentUserId) !== id ? String(item.parentUserId) : null;
    byId.set(id, { ...item, id, parentUserId: pId });
  }

  const roots: string[] = [];
  for (const [id, item] of byId.entries()) {
    const pId = item.parentUserId;
    if (pId && byId.has(pId)) {
      const list = childrenMap.get(pId) || [];
      list.push(id);
      childrenMap.set(pId, list);
    } else {
      roots.push(id);
    }
  }

  const sortByName = (a: string, b: string) =>
    (byId.get(a)?.name || '').localeCompare(byId.get(b)?.name || '', undefined, { sensitivity: 'base' });
  roots.sort(sortByName);
  for (const list of childrenMap.values()) {
    list.sort(sortByName);
  }

  const ordered: (T & { level: number })[] = [];
  const visited = new Set<string>();

  const walk = (id: string, level: number) => {
    if (visited.has(id) || !byId.has(id)) return;
    visited.add(id);
    const node = byId.get(id)!;
    ordered.push({ ...node, level });
    for (const childId of (childrenMap.get(id) || [])) {
      walk(childId, level + 1);
    }
  };

  for (const rootId of roots) {
    walk(rootId, 0);
  }
  for (const id of byId.keys()) {
    if (!visited.has(id)) {
      walk(id, 0);
    }
  }

  return ordered;
}

/**
 * Returns all descendant user IDs (direct and nested) under `rootUserId`.
 */
export function getUserDescendantIds<T extends { id: string; parentUserId?: string | null }>(
  items: T[],
  rootUserId: string
): Set<string> {
  const result = new Set<string>();
  const rootId = String(rootUserId);
  if (!rootId || !items || items.length === 0) return result;

  const queue: string[] = [rootId];
  const visited = new Set<string>([rootId]);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const u of items) {
      if (u.parentUserId && String(u.parentUserId) === curr) {
        const childId = String(u.id);
        if (!visited.has(childId)) {
          visited.add(childId);
          result.add(childId);
          queue.push(childId);
        }
      }
    }
  }

  return result;
}
