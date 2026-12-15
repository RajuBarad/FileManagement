import { describe, it, expect } from 'vitest';
import { resolveNotificationRoute, resolveNotificationTitle, urlBase64ToUint8Array } from '../utils/notification.util';
import { mergeRuntimeAppConfig } from './app-config.service';

describe('NotificationService helpers', () => {
  it('converts VAPID base64url public key into raw Uint8Array bytes', () => {
    // 65 zero bytes encoded as base64url (87 chars without padding)
    const raw = new Uint8Array(65);
    raw[0] = 0x04;
    raw[64] = 0x7f;
    const base64url = Buffer.from(raw).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

    const decoded = urlBase64ToUint8Array(base64url);
    expect(decoded).toHaveLength(65);
    expect(decoded[0]).toBe(0x04);
    expect(decoded[64]).toBe(0x7f);
  });

  it('resolves notification titles cleanly with custom title precedence', () => {
    expect(resolveNotificationTitle({ title: 'Urgent Update', type: 'Broadcast' })).toBe('Urgent Update');
    expect(resolveNotificationTitle({ type: 'TaskAssignment' })).toBe('New Task Assigned');
    expect(resolveNotificationTitle({ type: 'TaskReminderToday' })).toBe('Task Due TODAY');
    expect(resolveNotificationTitle({ type: 'UnknownType' }, 'BVA Drive')).toBe('BVA Drive');
  });

  it('resolves deep-link routes for tasks, reminders, and file/folder shares', () => {
    const taskRoute = resolveNotificationRoute({ type: 'TaskAssignment', referenceId: 42 });
    expect(taskRoute?.commands).toEqual(['/tasks']);
    expect(taskRoute?.queryParams?.['openTaskId']).toBe(42);

    const uuidTaskRoute = resolveNotificationRoute({
      type: 'TaskAssignment',
      referenceId: null,
      relatedId: '0C8106A9-9A26-4003-BB17-7D16BA1EFC33',
    });
    expect(uuidTaskRoute?.commands).toEqual(['/tasks']);
    expect(uuidTaskRoute?.queryParams?.['openTaskId']).toBe('0C8106A9-9A26-4003-BB17-7D16BA1EFC33');

    const reminderRoute = resolveNotificationRoute({ type: 'TaskReminderTomorrow', referenceId: 18 });
    expect(reminderRoute?.commands).toEqual(['/masters/application']);
    expect(reminderRoute?.queryParams?.['openTaskId']).toBe(18);

    const folderRoute = resolveNotificationRoute({ type: 'FolderShare', relatedId: 'abc-uuid-123' });
    expect(folderRoute?.commands).toEqual(['/files', 'abc-uuid-123']);

    const fileShareRoute = resolveNotificationRoute({ type: 'FileShare', relatedId: 'xyz' });
    expect(fileShareRoute?.commands).toEqual(['/shared']);

    const broadcastRoute = resolveNotificationRoute({ type: 'Broadcast', actionUrl: '/library' });
    expect(broadcastRoute).toBeNull();
  });

  it('merges notification settings from app-config.json with safe defaults', () => {
    const cfg = mergeRuntimeAppConfig({
      notifications: {
        enableWebPush: false,
        showOptInPrompt: false,
        soundEnabled: false,
        pollIntervalMs: 15000,
      },
    });
    expect(cfg.notifications).toEqual({
      enableWebPush: false,
      showOptInPrompt: false,
      soundEnabled: false,
      pollIntervalMs: 15000,
    });

    const fallback = mergeRuntimeAppConfig({ notifications: { pollIntervalMs: 500 } });
    expect(fallback.notifications.pollIntervalMs).toBe(10000);
  });
});
