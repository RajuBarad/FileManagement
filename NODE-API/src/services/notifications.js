const { query } = require('../config/db');
const { webpushEnsureSchema, sendToUser } = require('./webpush');
const { formatDateTime, isNumeric, safeInt } = require('../utils/helpers');

function resolveNotificationActionUrl(type, referenceId = null, relatedId = null, explicitActionUrl = null) {
  if (explicitActionUrl) return explicitActionUrl;

  switch (type) {
    case 'TaskAssignment':
      return referenceId ? `/tasks?openTaskId=${encodeURIComponent(String(referenceId))}` : '/tasks';
    case 'TaskReminderTomorrow':
    case 'TaskReminderToday':
      return referenceId
        ? `/masters/application?openTaskId=${encodeURIComponent(String(referenceId))}`
        : '/masters/application';
    case 'Task':
      return referenceId ? `/tasks?openTaskId=${encodeURIComponent(String(referenceId))}` : '/tasks';
    case 'FolderShare': {
      const id = relatedId || referenceId;
      return id ? `/files/${encodeURIComponent(String(id))}` : '/files';
    }
    case 'FileShare':
      return '/shared';
    case 'UnlockAlert':
      return '/files';
    default:
      return '/dashboard';
  }
}

async function createNotification(
  userId,
  title,
  message,
  type,
  referenceId = null,
  relatedId = null,
  actionUrl = null,
  createdByUserId = null,
  dispatchPush = true
) {
  if (!userId) return { id: null, pushResult: null };

  await webpushEnsureSchema();

  let intRefId = null;
  let guidRelatedId = relatedId ? String(relatedId) : null;

  if (referenceId !== null && referenceId !== undefined && referenceId !== '') {
    if (isNumeric(referenceId)) {
      intRefId = safeInt(referenceId);
    } else if (guidRelatedId === null) {
      guidRelatedId = String(referenceId);
    }
  }

  const resolvedActionUrl = resolveNotificationActionUrl(
    type,
    intRefId || guidRelatedId,
    guidRelatedId,
    actionUrl
  );

  let insertedId = null;
  try {
    const res = await query(
      `INSERT INTO Notifications (UserId, Title, Message, Type, ReferenceId, RelatedId, ActionUrl, CreatedByUserId, IsRead, CreatedAt)
       OUTPUT INSERTED.Id
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, GETDATE())`,
      [
        safeInt(userId),
        title,
        message,
        type,
        intRefId,
        guidRelatedId,
        resolvedActionUrl,
        createdByUserId ? safeInt(createdByUserId) : null
      ]
    );
    if (res.recordset?.[0]) {
      insertedId = safeInt(res.recordset[0].Id);
    }
  } catch (err) {
    console.error('[createNotification error]', err.message);
    return { id: null, pushResult: null };
  }

  let pushResult = null;
  if (dispatchPush) {
    const pushPayload = {
      id: insertedId,
      title,
      body: message,
      message,
      type,
      referenceId: intRefId,
      relatedId: guidRelatedId,
      actionUrl: resolvedActionUrl,
      tag: `notif-${insertedId || Date.now()}`,
      createdAt: formatDateTime(new Date())
    };
    pushResult = await sendToUser(userId, pushPayload);
  }

  return { id: insertedId, pushResult };
}

module.exports = {
  resolveNotificationActionUrl,
  createNotification
};
