import { describe, it, expect } from 'vitest';
import type { Task } from '../models/task.model';
import {
  filterTasksByCriteria,
  getDaysPastDue,
  getOverdueMoreThan7DaysTasksForUser,
  getOverdueMoreThanDaysTasksForUser,
  getOverdueRoleLabel,
  getTaskAssigneeSummary,
  isTaskOverdueMoreThan7DaysForUser,
  isTaskOverdueMoreThanDaysForUser,
  normalizeOverdueThresholdDays,
  sortTasksByOption,
} from './task-filters.util';

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: 't-1',
  title: 'Sample Task',
  description: '',
  status: 'Pending',
  priority: 'Medium',
  createdAt: new Date('2026-12-01T00:00:00'),
  assignedToUserId: '2',
  createdByUserId: '1',
  createdByName: 'Admin',
  assignees: [{ id: '2', name: 'Raju' }],
  ...overrides,
});

describe('task-filters.util', () => {
  const today = new Date(2026, 11, 15, 10, 30, 0); // Dec 15, 2026

  it('flags overdue > 7 days tasks for creator AND assigned users (excluding Done and unrelated users)', () => {
    const overdue8 = makeTask({ id: 't8', dueDate: new Date(2026, 11, 7), createdByUserId: '1' }); // 8d overdue -> YES
    const overdue7 = makeTask({ id: 't7', dueDate: new Date(2026, 11, 8), createdByUserId: '1' }); // exactly 7d -> NO
    const selfAssigned = makeTask({
      id: 'tSelf',
      dueDate: new Date(2026, 11, 2),
      createdByUserId: '1',
      assignees: [{ id: '1', name: 'Admin' }, { id: '3', name: 'User1' }],
    });
    const assignedToMe = makeTask({
      id: 'tAssigned',
      dueDate: new Date(2026, 11, 3),
      createdByUserId: '2',
      createdByName: 'Manager',
      assignees: [{ id: '1', name: 'Admin' }],
    });
    const unrelated = makeTask({
      id: 'tUnrelated',
      dueDate: new Date(2026, 11, 1),
      createdByUserId: '2',
      assignedToUserId: '3',
      assignees: [{ id: '3', name: 'User1' }],
    });
    const completedOld = makeTask({ id: 'tDone', dueDate: new Date(2026, 11, 1), status: 'Completed', createdByUserId: '1' });
    const customDone = makeTask({ id: 'tCust', dueDate: new Date(2026, 11, 1), status: 'Approved', createdByUserId: '1' });

    const completedSections = new Set(['Approved']);

    expect(getDaysPastDue(overdue8.dueDate, today)).toBe(8);
    expect(getDaysPastDue(overdue7.dueDate, today)).toBe(7);
    expect(isTaskOverdueMoreThan7DaysForUser(overdue8, '1', completedSections, today)).toBe(true);
    expect(isTaskOverdueMoreThan7DaysForUser(overdue8, '2', completedSections, today)).toBe(true); // assigned user
    expect(isTaskOverdueMoreThan7DaysForUser(overdue7, '1', completedSections, today)).toBe(false);
    expect(isTaskOverdueMoreThan7DaysForUser(assignedToMe, '1', completedSections, today)).toBe(true); // assigned user
    expect(isTaskOverdueMoreThan7DaysForUser(unrelated, '1', completedSections, today)).toBe(false);
    expect(isTaskOverdueMoreThan7DaysForUser(completedOld, '1', completedSections, today)).toBe(false);
    expect(isTaskOverdueMoreThan7DaysForUser(customDone, '1', completedSections, today)).toBe(false);

    const flagged = getOverdueMoreThan7DaysTasksForUser(
      [overdue8, overdue7, selfAssigned, assignedToMe, unrelated, completedOld, customDone],
      '1',
      completedSections,
      today
    );
    expect(flagged.map((t) => t.id)).toEqual(['tSelf', 'tAssigned', 't8']);

    expect(getOverdueRoleLabel(overdue8, '1')).toBe('Created by You');
    expect(getOverdueRoleLabel(assignedToMe, '1')).toBe('Assigned to You');
    expect(getOverdueRoleLabel(selfAssigned, '1')).toBe('Created & Assigned');

    const selfSummary = getTaskAssigneeSummary(selfAssigned, '1');
    expect(selfSummary.includesSameUser).toBe(true);
    expect(selfSummary.nonCreatorItems.map((i) => i.name)).toEqual(['User1']);
    expect(selfSummary.label).toBe('User1');
  });

  it('filters tasks inclusively between from and to dates', () => {
    const t1 = makeTask({ id: 'a', dueDate: new Date(2026, 11, 5) });
    const t2 = makeTask({ id: 'b', dueDate: new Date(2026, 11, 10) });
    const t3 = makeTask({ id: 'c', dueDate: new Date(2026, 11, 20) });
    const tNoDate = makeTask({ id: 'd', dueDate: undefined });

    const filtered = filterTasksByCriteria(
      [t1, t2, t3, tNoDate],
      {
        priority: 'All',
        assigneeId: 'All',
        dueDatePreset: 'All',
        dateFrom: '2026-12-05',
        dateTo: '2026-12-10',
      },
      undefined,
      today
    );

    expect(filtered.map((t) => t.id)).toEqual(['a', 'b']);

    const presetOverdue7 = filterTasksByCriteria(
      [t1, t2, t3, tNoDate],
      {
        priority: 'All',
        assigneeId: 'All',
        dueDatePreset: 'Overdue > 7 Days',
        dateFrom: '',
        dateTo: '',
      },
      undefined,
      today
    );
    expect(presetOverdue7.map((t) => t.id)).toEqual(['a']); // Dec 5 is 10d past Dec 15
  });

  it('sorts tasks by due date ascending/descending keeping tasks without due dates last', () => {
    const tEarly = makeTask({ id: 'early', dueDate: new Date(2026, 11, 2), priority: 'Low' });
    const tMid = makeTask({ id: 'mid', dueDate: new Date(2026, 11, 10), priority: 'High' });
    const tLate = makeTask({ id: 'late', dueDate: new Date(2026, 11, 25), priority: 'Medium' });
    const tNoDateHigh = makeTask({ id: 'nodate', dueDate: undefined, priority: 'High' });

    expect(sortTasksByOption([tLate, tNoDateHigh, tEarly, tMid], 'dueDateAsc').map((t) => t.id)).toEqual([
      'early',
      'mid',
      'late',
      'nodate',
    ]);

    expect(sortTasksByOption([tEarly, tNoDateHigh, tLate, tMid], 'dueDateDesc').map((t) => t.id)).toEqual([
      'late',
      'mid',
      'early',
      'nodate',
    ]);

    expect(sortTasksByOption([tEarly, tLate, tMid], 'priority').map((t) => t.id)).toEqual(['mid', 'late', 'early']);
  });

  it('supports Last 7/15/30 Days presets', () => {
    const tLast7 = makeTask({ id: 'l7', dueDate: new Date(2026, 11, 10) }); // Dec 10 -> 5 days ago
    const tLast15 = makeTask({ id: 'l15', dueDate: new Date(2026, 11, 2) }); // Dec 2 -> 13 days ago
    const tLast30 = makeTask({ id: 'l30', dueDate: new Date(2026, 10, 20) }); // Nov 20 -> 25 days ago

    const all = [tLast7, tLast15, tLast30];

    expect(
      filterTasksByCriteria(all, { priority: 'All', assigneeId: 'All', dueDatePreset: 'Last 7 Days', dateFrom: '', dateTo: '' }, undefined, today).map((t) => t.id)
    ).toEqual(['l7']);

    expect(
      filterTasksByCriteria(all, { priority: 'All', assigneeId: 'All', dueDatePreset: 'Last 15 Days', dateFrom: '', dateTo: '' }, undefined, today).map((t) => t.id)
    ).toEqual(['l7', 'l15']);

    expect(
      filterTasksByCriteria(all, { priority: 'All', assigneeId: 'All', dueDatePreset: 'Last 30 Days', dateFrom: '', dateTo: '' }, undefined, today).map((t) => t.id)
    ).toEqual(['l7', 'l15', 'l30']);
  });

  it('supports configurable overdue threshold days (e.g., 3, 10, 0-365 clamping)', () => {
    const t4 = makeTask({ id: 't4', dueDate: new Date(2026, 11, 11), createdByUserId: '1' }); // 4d overdue
    const t12 = makeTask({ id: 't12', dueDate: new Date(2026, 11, 3), createdByUserId: '1' }); // 12d overdue

    expect(normalizeOverdueThresholdDays(10)).toBe(10);
    expect(normalizeOverdueThresholdDays(-5)).toBe(0);
    expect(normalizeOverdueThresholdDays(999)).toBe(365);

    expect(isTaskOverdueMoreThanDaysForUser(t4, '1', 3, undefined, today)).toBe(true);
    expect(isTaskOverdueMoreThanDaysForUser(t4, '1', 7, undefined, today)).toBe(false);
    expect(getOverdueMoreThanDaysTasksForUser([t4, t12], '1', 3, undefined, today).map((t) => t.id)).toEqual(['t12', 't4']);
    expect(getOverdueMoreThanDaysTasksForUser([t4, t12], '1', 10, undefined, today).map((t) => t.id)).toEqual(['t12']);

    expect(
      filterTasksByCriteria(
        [t4, t12],
        { priority: 'All', assigneeId: 'All', dueDatePreset: 'Overdue > Threshold', dateFrom: '', dateTo: '', overdueThresholdDays: 10 },
        undefined,
        today
      ).map((t) => t.id)
    ).toEqual(['t12']);
  });

  it('filters tasks by name (title) and description case-insensitively', () => {
    const t1 = makeTask({ id: 's1', title: 'GST Return Filing', description: 'Prepare monthly GSTR-3B report', priority: 'High' });
    const t2 = makeTask({ id: 's2', title: 'Client Meeting', description: 'Discuss income tax audit', priority: 'Medium' });
    const t3 = makeTask({ id: 's3', title: 'Server Backup', description: 'Verify SQL Express snapshot', priority: 'Low' });
    const all = [t1, t2, t3];

    expect(
      filterTasksByCriteria(all, { searchQuery: '  gst  ', priority: 'All', assigneeId: 'All', dueDatePreset: 'All', dateFrom: '', dateTo: '' }).map((t) => t.id)
    ).toEqual(['s1']);

    expect(
      filterTasksByCriteria(all, { searchQuery: 'INCOME TAX', priority: 'All', assigneeId: 'All', dueDatePreset: 'All', dateFrom: '', dateTo: '' }).map((t) => t.id)
    ).toEqual(['s2']);

    expect(
      filterTasksByCriteria(all, { searchQuery: 'sql', priority: 'Low', assigneeId: 'All', dueDatePreset: 'All', dateFrom: '', dateTo: '' }).map((t) => t.id)
    ).toEqual(['s3']);

    expect(
      filterTasksByCriteria(all, { searchQuery: 'sql', priority: 'High', assigneeId: 'All', dueDatePreset: 'All', dateFrom: '', dateTo: '' }).map((t) => t.id)
    ).toEqual([]);

    expect(
      filterTasksByCriteria(all, { searchQuery: '   ', priority: 'All', assigneeId: 'All', dueDatePreset: 'All', dateFrom: '', dateTo: '' }).map((t) => t.id)
    ).toEqual(['s1', 's2', 's3']);
  });
});
