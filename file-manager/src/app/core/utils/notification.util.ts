export interface Notification {
  id: number | string;
  title?: string;
  message: string;
  type:
    | 'Info'
    | 'UnlockAlert'
    | 'Share'
    | 'FileShare'
    | 'FolderShare'
    | 'PendingUnlockRequest'
    | 'TaskAssignment'
    | 'TaskReminderTomorrow'
    | 'TaskReminderToday'
    | 'Broadcast'
    | 'Announcement'
    | 'Test'
    | 'Task'
    | string;
  relatedId: string | null;
  referenceId?: number | string | null;
  parentId?: string | null;
  actionUrl?: string | null;
  createdAt: any;
  isRead?: boolean;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData =
    typeof atob === 'function'
      ? atob(base64)
      : (globalThis as any).Buffer
        ? (globalThis as any).Buffer.from(base64, 'base64').toString('binary')
        : '';
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function resolveNotificationTitle(n: Partial<Notification>, defaultBrand = 'Notification'): string {
  if (n.title && String(n.title).trim()) {
    return String(n.title).trim();
  }
  switch (n.type) {
    case 'UnlockAlert':
      return 'File Unlocked';
    case 'PendingUnlockRequest':
      return 'Pending Unlock Request';
    case 'TaskAssignment':
      return 'New Task Assigned';
    case 'FolderShare':
      return 'Folder Shared';
    case 'FileShare':
      return 'File Shared';
    case 'TaskReminderTomorrow':
      return 'Task Due Tomorrow';
    case 'TaskReminderToday':
      return 'Task Due TODAY';
    case 'Broadcast':
    case 'Announcement':
      return 'Announcement';
    case 'Test':
      return 'Test Notification';
    default:
      return defaultBrand;
  }
}

export function resolveNotificationRoute(n: Partial<Notification>): { commands: any[]; queryParams?: Record<string, any> } | null {
  const taskId = n.referenceId || n.relatedId;
  if (n.type === 'TaskAssignment' && taskId) {
    return { commands: ['/tasks'], queryParams: { openTaskId: taskId, t: Date.now() } };
  }
  if ((n.type === 'TaskReminderTomorrow' || n.type === 'TaskReminderToday') && taskId) {
    return { commands: ['/masters/application'], queryParams: { openTaskId: taskId, t: Date.now() } };
  }
  if (n.type === 'Task' && taskId) {
    return { commands: ['/tasks'], queryParams: { openTaskId: taskId, t: Date.now() } };
  }
  if (n.type === 'PendingUnlockRequest') {
    if (n.parentId === 'shared') return { commands: ['/shared'] };
    if (n.parentId) return { commands: ['/files', n.parentId] };
    return { commands: ['/files'] };
  }
  if (n.type === 'FolderShare') {
    const folderId = n.relatedId || n.referenceId;
    return folderId ? { commands: ['/files', folderId] } : { commands: ['/files'] };
  }
  if (n.type === 'FileShare') {
    return { commands: ['/shared'] };
  }
  if (n.actionUrl) {
    return null; // Caller uses navigateByUrl(n.actionUrl)
  }
  return null;
}
