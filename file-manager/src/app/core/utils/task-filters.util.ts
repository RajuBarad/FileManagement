import type { Task } from '../models/task.model';

export type TaskSortOption = 'priority' | 'dueDateAsc' | 'dueDateDesc';

export interface TaskFilterCriteria {
  searchQuery?: string;
  priority: string;
  assigneeId: string;
  dueDatePreset: string;
  dateFrom: string;
  dateTo: string;
  overdueThresholdDays?: number;
}

export interface TaskAssigneeItem {
  id: string;
  name: string;
  isSelf: boolean;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const PRIORITY_ORDER: Record<string, number> = { High: 3, Medium: 2, Low: 1 };

/**
 * Parses a Date or date string into a local-timezone midnight Date so calendar comparisons avoid UTC shifts.
 */
export function normalizeToLocalMidnight(value: Date | string | null | undefined): Date | null {
  if (!value) return null;

  if (typeof value === 'string') {
    const trimmed = value.trim();
    const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (dateOnlyMatch) {
      return new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]), 0, 0, 0, 0);
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 0, 0, 0, 0);
  }

  if (Number.isNaN(value.getTime())) return null;
  return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 0, 0, 0, 0);
}

/**
 * Returns whole calendar days between dueDate and referenceDate (positive = overdue, 0 = due today, negative = future).
 */
export function getDaysPastDue(
  dueDate: Date | string | null | undefined,
  referenceDate: Date = new Date()
): number | null {
  const due = normalizeToLocalMidnight(dueDate);
  const ref = normalizeToLocalMidnight(referenceDate);
  if (!due || !ref) return null;
  return Math.round((ref.getTime() - due.getTime()) / MS_PER_DAY);
}

export function isTaskCompletedStatus(
  status: string | null | undefined,
  completedSectionIds?: ReadonlySet<string>
): boolean {
  if (!status) return false;
  if (status === 'Done' || status === 'Completed') return true;
  return completedSectionIds ? completedSectionIds.has(status) : false;
}

export function isUserInvolvedInTask(task: Task, currentUserId: string | null | undefined): boolean {
  if (!currentUserId || !task) return false;
  const uid = String(currentUserId);
  if (String(task.createdByUserId) === uid) return true;
  if (task.assignedToUserId && String(task.assignedToUserId) === uid) return true;
  return Array.isArray(task.assignees) && task.assignees.some((a) => String(a.id) === uid);
}

export function normalizeOverdueThresholdDays(days: unknown, fallback: number = 7): number {
  const num = Number(days);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(365, Math.floor(num)));
}

export function isTaskOverdueMoreThanDaysForUser(
  task: Task,
  currentUserId: string | null | undefined,
  thresholdDays: number = 7,
  completedSectionIds?: ReadonlySet<string>,
  referenceDate: Date = new Date()
): boolean {
  if (!isUserInvolvedInTask(task, currentUserId)) return false;
  if (isTaskCompletedStatus(task.status, completedSectionIds)) return false;

  const threshold = normalizeOverdueThresholdDays(thresholdDays, 7);
  const daysPast = getDaysPastDue(task.dueDate, referenceDate);
  return daysPast !== null && daysPast > threshold;
}

export function isTaskOverdueMoreThan7DaysForUser(
  task: Task,
  currentUserId: string | null | undefined,
  completedSectionIds?: ReadonlySet<string>,
  referenceDate: Date = new Date()
): boolean {
  return isTaskOverdueMoreThanDaysForUser(task, currentUserId, 7, completedSectionIds, referenceDate);
}

export function getOverdueMoreThanDaysTasksForUser(
  tasks: Task[],
  currentUserId: string | null | undefined,
  thresholdDays: number = 7,
  completedSectionIds?: ReadonlySet<string>,
  referenceDate: Date = new Date()
): Task[] {
  return tasks
    .filter((task) => isTaskOverdueMoreThanDaysForUser(task, currentUserId, thresholdDays, completedSectionIds, referenceDate))
    .sort((a, b) => {
      const timeA = normalizeToLocalMidnight(a.dueDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      const timeB = normalizeToLocalMidnight(b.dueDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      if (timeA !== timeB) return timeA - timeB;
      return (PRIORITY_ORDER[b.priority] || 0) - (PRIORITY_ORDER[a.priority] || 0);
    });
}

export function getOverdueMoreThan7DaysTasksForUser(
  tasks: Task[],
  currentUserId: string | null | undefined,
  completedSectionIds?: ReadonlySet<string>,
  referenceDate: Date = new Date()
): Task[] {
  return getOverdueMoreThanDaysTasksForUser(tasks, currentUserId, 7, completedSectionIds, referenceDate);
}

export function getOverdueRoleLabel(task: Task, currentUserId: string | null | undefined): string {
  if (!currentUserId) return 'Overdue > 7d';
  const uid = String(currentUserId);
  const isCreator = String(task.createdByUserId) === uid;
  const isAssignee =
    (task.assignedToUserId && String(task.assignedToUserId) === uid) ||
    (Array.isArray(task.assignees) && task.assignees.some((a) => String(a.id) === uid));

  if (isCreator && isAssignee) return 'Created & Assigned';
  if (isCreator) return 'Created by You';
  if (isAssignee) return 'Assigned to You';
  return 'Overdue > 7d';
}

export function getTaskAssigneeSummary(
  task: Task,
  currentUserId: string | null | undefined
): {
  label: string;
  includesSameUser: boolean;
  assigneeItems: TaskAssigneeItem[];
  nonCreatorItems: TaskAssigneeItem[];
} {
  const items: TaskAssigneeItem[] = [];
  const seenIds = new Set<string>();

  if (Array.isArray(task.assignees) && task.assignees.length > 0) {
    for (const assignee of task.assignees) {
      const idStr = String(assignee.id);
      if (seenIds.has(idStr)) continue;
      seenIds.add(idStr);
      const isSelf = !!currentUserId && idStr === String(currentUserId);
      items.push({
        id: idStr,
        name: assignee.name || (isSelf ? 'You' : `User #${idStr}`),
        isSelf,
      });
    }
  } else if (task.assignedToUserId) {
    const idStr = String(task.assignedToUserId);
    const isSelf = !!currentUserId && idStr === String(currentUserId);
    items.push({
      id: idStr,
      name: task.assignedToName || task.assigneeName || (isSelf ? 'You' : `User #${idStr}`),
      isSelf,
    });
  }

  const creatorIdStr = task.createdByUserId ? String(task.createdByUserId) : null;
  const nonCreatorItems = creatorIdStr ? items.filter((i) => i.id !== creatorIdStr) : items;

  const includesSameUser = items.some((i) => i.isSelf);
  const label =
    nonCreatorItems.length > 0
      ? nonCreatorItems.map((i) => i.name).join(', ')
      : items.length > 0
        ? items.map((i) => i.name).join(', ')
        : task.createdByName || 'Unassigned';

  return { label, includesSameUser, assigneeItems: items, nonCreatorItems };
}

export function filterTasksByCriteria(
  tasks: Task[],
  criteria: TaskFilterCriteria,
  completedSectionIds?: ReadonlySet<string>,
  referenceDate: Date = new Date()
): Task[] {
  const fromDay = normalizeToLocalMidnight(criteria.dateFrom);
  const toDay = normalizeToLocalMidnight(criteria.dateTo);
  const hasRange = fromDay !== null || toDay !== null;
  const refDay = normalizeToLocalMidnight(referenceDate);
  const preset = criteria.dueDatePreset || 'All';
  const query = (criteria.searchQuery || '').trim().toLowerCase();

  return tasks.filter((task) => {
    if (query) {
      const titleMatch = (task.title || '').toLowerCase().includes(query);
      const descMatch = (task.description || '').toLowerCase().includes(query);
      if (!titleMatch && !descMatch) {
        return false;
      }
    }

    if (criteria.priority !== 'All' && task.priority !== criteria.priority) {
      return false;
    }

    if (criteria.assigneeId !== 'All') {
      const hasAssignee = task.assignees?.some((a) => String(a.id) === String(criteria.assigneeId));
      if (!hasAssignee && String(task.assignedToUserId) !== String(criteria.assigneeId)) {
        return false;
      }
    }

    const taskDay = normalizeToLocalMidnight(task.dueDate);

    if (preset && preset !== 'All' && preset !== 'Custom Range') {
      if (!taskDay || !refDay) {
        if (preset !== 'No Date') return false;
      } else {
        const dayDiffFromToday = Math.round((taskDay.getTime() - refDay.getTime()) / MS_PER_DAY);
        if (preset === 'Overdue') {
          if (dayDiffFromToday >= 0 || isTaskCompletedStatus(task.status, completedSectionIds)) return false;
        } else if (preset === 'Overdue > Threshold' || preset === 'Overdue > 7 Days') {
          const threshold = normalizeOverdueThresholdDays(criteria.overdueThresholdDays, 7);
          if (dayDiffFromToday >= -threshold || isTaskCompletedStatus(task.status, completedSectionIds)) return false;
        } else if (preset === 'Today') {
          if (dayDiffFromToday !== 0) return false;
        } else if (preset === 'This Week') {
          if (dayDiffFromToday < 0 || dayDiffFromToday > 7) return false;
        } else if (preset === 'Last 7 Days') {
          if (dayDiffFromToday < -7 || dayDiffFromToday > 0) return false;
        } else if (preset === 'Last 15 Days') {
          if (dayDiffFromToday < -15 || dayDiffFromToday > 0) return false;
        } else if (preset === 'Last 30 Days') {
          if (dayDiffFromToday < -30 || dayDiffFromToday > 0) return false;
        } else if (preset === 'No Date') {
          return false;
        }
      }
    }

    if ((preset === 'Custom Range' || preset === 'All') && hasRange) {
      if (!taskDay) return false;
      if (fromDay && taskDay.getTime() < fromDay.getTime()) return false;
      if (toDay && taskDay.getTime() > toDay.getTime()) return false;
    }

    return true;
  });
}

export function sortTasksByOption(tasks: Task[], sortBy: TaskSortOption): Task[] {
  if (sortBy === 'priority') {
    return [...tasks].sort((a, b) => (PRIORITY_ORDER[b.priority] || 0) - (PRIORITY_ORDER[a.priority] || 0));
  }

  const direction = sortBy === 'dueDateAsc' ? 1 : -1;
  return [...tasks].sort((a, b) => {
    const timeA = normalizeToLocalMidnight(a.dueDate)?.getTime() ?? null;
    const timeB = normalizeToLocalMidnight(b.dueDate)?.getTime() ?? null;

    if (timeA !== null && timeB !== null) {
      if (timeA !== timeB) return (timeA - timeB) * direction;
      return (PRIORITY_ORDER[b.priority] || 0) - (PRIORITY_ORDER[a.priority] || 0);
    }

    // Tasks without a due date always stay at the bottom
    if (timeA === null && timeB !== null) return 1;
    if (timeA !== null && timeB === null) return -1;
    return (PRIORITY_ORDER[b.priority] || 0) - (PRIORITY_ORDER[a.priority] || 0);
  });
}
