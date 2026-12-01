import { describe, it, expect } from 'vitest';
import { buildUserHierarchyTree, getUserDescendantIds } from './user-hierarchy.util';

describe('user-hierarchy.util', () => {
  it('orders multi-level user hierarchy depth-first with accurate levels (Image 1 scenario)', () => {
    const input = [
      { id: '1', name: 'admin', parentUserId: null },
      { id: '2', name: 'Raju', parentUserId: null },
      { id: '3', name: 'sanjay', parentUserId: null },
      { id: '4', name: 'User2', parentUserId: null },
      { id: '5', name: 'User1', parentUserId: '2' },
      { id: '6', name: 'test', parentUserId: '5' },
      { id: '7', name: 'user3-user1', parentUserId: '5' },
    ];

    const ordered = buildUserHierarchyTree(input);
    expect(ordered.map(u => `${'  '.repeat(u.level)}${u.name}`)).toEqual([
      'admin',
      'Raju',
      '  User1',
      '    test',
      '    user3-user1',
      'sanjay',
      'User2',
    ]);
    expect(ordered.map(u => u.level)).toEqual([0, 0, 1, 2, 2, 0, 0]);
  });

  it('guards against self-parenting, cycles, and missing parent IDs without dropping users', () => {
    const input = [
      { id: '1', name: 'Self', parentUserId: '1' },
      { id: '2', name: 'Orphan', parentUserId: '999' },
      { id: '3', name: 'CycleA', parentUserId: '4' },
      { id: '4', name: 'CycleB', parentUserId: '3' },
    ];

    const ordered = buildUserHierarchyTree(input);
    expect(ordered).toHaveLength(4);
    expect(new Set(ordered.map(u => u.id))).toEqual(new Set(['1', '2', '3', '4']));
  });

  it('collects direct and nested descendant IDs without including ancestors or siblings', () => {
    const users = [
      { id: '1', name: 'admin', parentUserId: null },
      { id: '2', name: 'Raju', parentUserId: null },
      { id: '3', name: 'sanjay', parentUserId: null },
      { id: '5', name: 'User1', parentUserId: '2' },
      { id: '6', name: 'test', parentUserId: '5' },
      { id: '7', name: 'user3-user1', parentUserId: '5' },
    ];

    const rajuDescendants = getUserDescendantIds(users, '2');
    expect(Array.from(rajuDescendants).sort()).toEqual(['5', '6', '7']);

    const user1Descendants = getUserDescendantIds(users, '5');
    expect(Array.from(user1Descendants).sort()).toEqual(['6', '7']);

    const adminDescendants = getUserDescendantIds(users, '1');
    expect(adminDescendants.size).toBe(0);
  });
});
