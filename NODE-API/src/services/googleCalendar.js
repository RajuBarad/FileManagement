const crypto = require('crypto');
const { query } = require('../config/db');
const env = require('../config/env');
const { formatDate, formatDateTime, safeInt } = require('../utils/helpers');

let schemaEnsured = false;

/**
 * Pure helper: formats a task DueDate into Google Calendar all-day start/end dates.
 * Google Calendar all-day end.date is exclusive, so end = start + 1 day.
 */
function gcalFormatAllDayEventDates(dueDateValue) {
  const startDate = formatDate(dueDateValue);
  if (!startDate) return null;
  const parts = startDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  if (Number.isNaN(dt.getTime())) return null;
  dt.setUTCDate(dt.getUTCDate() + 1);
  const endDate = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
  return { startDate, endDate };
}

function gcalExtractDueDateFromEvent(event) {
  if (event?.start?.date && String(event.start.date).trim() !== '') {
    return String(event.start.date).trim().slice(0, 10);
  }
  if (event?.start?.dateTime && String(event.start.dateTime).trim() !== '') {
    return formatDate(event.start.dateTime);
  }
  return null;
}

function gcalPriorityToColorId(priority) {
  const p = String(priority || '').trim().toLowerCase();
  if (p === 'high') return '11';
  if (p === 'medium') return '5';
  if (p === 'low') return '2';
  return '9';
}

function gcalComputeSyncHash(title, description, dueDate, priority = 'Medium') {
  const dates = gcalFormatAllDayEventDates(dueDate);
  const rawP = String(priority || '').trim().toLowerCase();
  const normP = rawP ? rawP[0].toUpperCase() + rawP.slice(1) : 'Medium';
  const normalized = {
    title: String(title || '').trim(),
    description: String(description || '').replace(/\r\n/g, '\n').trim(),
    dueDate: dates ? dates.startDate : '',
    priority: normP
  };
  return crypto.createHash('sha256').update(JSON.stringify(normalized), 'utf8').digest('hex');
}

function gcalIsCompletedStatusValue(status, completedSectionIds = []) {
  const norm = String(status || '').trim().toLowerCase();
  if (norm === 'done' || norm === 'completed') return true;
  return completedSectionIds.some((secId) => String(secId || '').trim().toLowerCase() === norm);
}

function gcalBuildEventPayload(task) {
  const dates = gcalFormatAllDayEventDates(task?.DueDate ?? null);
  if (!dates) return null;

  return {
    summary: String(task.Title || 'Untitled Task').trim(),
    description: String(task.Description || ''),
    start: { date: dates.startDate },
    end: { date: dates.endDate },
    colorId: gcalPriorityToColorId(task.Priority || 'Medium'),
    reminders: { useDefault: true },
    extendedProperties: {
      private: {
        appSource: 'bva-drive',
        appTaskId: String(task.Id),
        appPriority: String(task.Priority || 'Medium')
      }
    }
  };
}

async function gcalEnsureSchema() {
  if (schemaEnsured) return;

  let taskIdColType = 'UNIQUEIDENTIFIER';
  try {
    const typeRes = await query(
      "SELECT TOP 1 UPPER(DATA_TYPE) as DataType FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'Tasks' AND COLUMN_NAME = 'Id'"
    );
    const dt = typeRes.recordset?.[0]?.DataType;
    if (dt && dt !== 'UNIQUEIDENTIFIER') {
      taskIdColType = 'INT';
    }
  } catch (_) {
    // default to UNIQUEIDENTIFIER
  }

  const queries = [
    `IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[AppSettings]') AND type in (N'U'))
     BEGIN
         CREATE TABLE AppSettings (
             Id INT IDENTITY(1,1) PRIMARY KEY,
             SettingKey NVARCHAR(100) NOT NULL UNIQUE,
             SettingValue NVARCHAR(MAX) NOT NULL,
             UpdatedAt DATETIME DEFAULT GETDATE()
         );
     END`,
    `IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Tasks]') AND name = 'UpdatedAt')
     BEGIN
         ALTER TABLE Tasks ADD UpdatedAt DATETIME NULL;
     END`,
    `IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Tasks]') AND name = 'CompletedAt')
     BEGIN
         ALTER TABLE Tasks ADD CompletedAt DATETIME NULL;
     END`,
    `IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[GoogleCalendarConnections]') AND type in (N'U'))
     BEGIN
         CREATE TABLE GoogleCalendarConnections (
             Id INT IDENTITY(1,1) PRIMARY KEY,
             UserId INT NOT NULL UNIQUE,
             GoogleEmail NVARCHAR(255) NULL,
             CalendarId NVARCHAR(255) NOT NULL DEFAULT 'primary',
             CalendarName NVARCHAR(255) NULL,
             CalendarMode NVARCHAR(30) NOT NULL DEFAULT 'primary',
             SyncScope NVARCHAR(30) NOT NULL DEFAULT 'all',
             AccessToken NVARCHAR(MAX) NULL,
             RefreshToken NVARCHAR(MAX) NULL,
             TokenExpiresAt DATETIME2 NULL,
             SyncToken NVARCHAR(500) NULL,
             SyncEnabled BIT NOT NULL DEFAULT 1,
             LastSyncedAt DATETIME2 NULL,
             LastError NVARCHAR(500) NULL,
             CreatedAt DATETIME2 DEFAULT GETDATE(),
             UpdatedAt DATETIME2 DEFAULT GETDATE(),
             FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE
         );
     END`,
    `IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[TaskCalendarEvents]') AND type in (N'U'))
     BEGIN
         CREATE TABLE TaskCalendarEvents (
             Id INT IDENTITY(1,1) PRIMARY KEY,
             TaskId ${taskIdColType} NOT NULL,
             UserId INT NOT NULL,
             CalendarId NVARCHAR(255) NOT NULL DEFAULT 'primary',
             GoogleEventId NVARCHAR(255) NOT NULL,
             GoogleEtag NVARCHAR(255) NULL,
             HtmlLink NVARCHAR(500) NULL,
             LastSyncedHash NVARCHAR(64) NULL,
             SyncStatus NVARCHAR(30) NOT NULL DEFAULT 'synced',
             LastError NVARCHAR(500) NULL,
             LastPushedAt DATETIME2 NULL,
             LastPulledAt DATETIME2 NULL,
             FOREIGN KEY (TaskId) REFERENCES Tasks(Id) ON DELETE CASCADE,
             FOREIGN KEY (UserId) REFERENCES Users(Id),
             CONSTRAINT UQ_TaskCalendar_Task_User UNIQUE (TaskId, UserId)
         );
         CREATE INDEX IX_TaskCalendarEvents_UserEvent ON TaskCalendarEvents (UserId, GoogleEventId);
     END`,
    `IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[GoogleOAuthStates]') AND type in (N'U'))
     BEGIN
         CREATE TABLE GoogleOAuthStates (
             StateToken VARCHAR(128) PRIMARY KEY,
             UserId INT NOT NULL,
             OriginUrl NVARCHAR(500) NULL,
             ExpiresAt DATETIME2 NOT NULL,
             CreatedAt DATETIME2 DEFAULT GETDATE(),
             FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE
         );
     END`
  ];

  for (const sqlText of queries) {
    try {
      await query(sqlText);
    } catch (err) {
      console.error('[gcalEnsureSchema]', err.message);
    }
  }
  schemaEnsured = true;
}

async function gcalGetSetting(key, defaultValue = '') {
  try {
    const res = await query('SELECT SettingValue FROM AppSettings WHERE SettingKey = ?', [key]);
    if (res.recordset?.[0]) {
      return String(res.recordset[0].SettingValue ?? '');
    }
  } catch (_) {
    // ignore
  }
  return defaultValue;
}

async function gcalSetSetting(key, value) {
  const val = String(value ?? '');
  await query(
    `IF EXISTS (SELECT 1 FROM AppSettings WHERE SettingKey = ?)
     BEGIN
         UPDATE AppSettings SET SettingValue = ?, UpdatedAt = GETDATE() WHERE SettingKey = ?
     END
     ELSE
     BEGIN
         INSERT INTO AppSettings (SettingKey, SettingValue, UpdatedAt) VALUES (?, ?, GETDATE())
     END`,
    [key, val, key, key, val]
  );
  return true;
}

function gcalDefaultRedirectUri(baseUrl = null) {
  const base = (baseUrl || env.apiBaseUrl || `http://localhost:${env.port}`).replace(/\/+$/, '');
  return `${base}/google-calendar/oauth_callback.php`;
}

async function gcalGetOAuthConfig(baseUrl = null) {
  await gcalEnsureSchema();
  const clientId = (await gcalGetSetting('google_oauth_client_id', '')).trim();
  const clientSecret = (await gcalGetSetting('google_oauth_client_secret', '')).trim();
  const customRedirect = (await gcalGetSetting('google_oauth_redirect_uri', '')).trim();
  const enabledRaw = (await gcalGetSetting('google_calendar_enabled', '1')).trim().toLowerCase();
  const enabled = enabledRaw !== '0' && enabledRaw !== 'false';
  const defaultRedirectUri = gcalDefaultRedirectUri(baseUrl);
  const redirectUri = customRedirect !== '' ? customRedirect : defaultRedirectUri;

  return {
    enabled,
    clientId,
    clientSecret,
    redirectUri,
    defaultRedirectUri,
    configured: clientId !== '' && clientSecret !== ''
  };
}

async function gcalHttpRequest(method, url, headers = {}, body = null, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: method.toUpperCase(),
      headers,
      body: body !== null ? body : undefined,
      signal: controller.signal
    });
    const text = await resp.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch (_) {
      json = null;
    }
    const ok = resp.status >= 200 && resp.status < 300;
    return {
      status: resp.status,
      body: text,
      json,
      error: ok
        ? null
        : json?.error_description || json?.error?.message || `HTTP ${resp.status}`
    };
  } catch (err) {
    return {
      status: 0,
      body: '',
      json: null,
      error: err?.message || 'HTTP request failed'
    };
  } finally {
    clearTimeout(timer);
  }
}

async function gcalGetConnection(userId) {
  await gcalEnsureSchema();
  const res = await query('SELECT * FROM GoogleCalendarConnections WHERE UserId = ?', [safeInt(userId)]);
  return res.recordset?.[0] || null;
}

async function gcalGetValidAccessToken(connectionRow) {
  const accessToken = String(connectionRow?.AccessToken || '');
  const refreshToken = String(connectionRow?.RefreshToken || '');
  const expiresAt = connectionRow?.TokenExpiresAt;

  if (accessToken && expiresAt instanceof Date) {
    const buffer = Date.now() + 60 * 1000;
    if (expiresAt.getTime() > buffer) {
      return accessToken;
    }
  }

  if (!refreshToken) return null;

  const oauth = await gcalGetOAuthConfig();
  if (!oauth.configured) return null;

  const body = new URLSearchParams({
    client_id: oauth.clientId,
    client_secret: oauth.clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  }).toString();

  const res = await gcalHttpRequest(
    'POST',
    'https://oauth2.googleapis.com/token',
    { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    10000
  );

  if (res.status === 200 && res.json?.access_token) {
    const newAccessToken = String(res.json.access_token);
    const expiresIn = Math.max(60, safeInt(res.json.expires_in, 3600));
    const newExpiresAt = formatDateTime(new Date(Date.now() + expiresIn * 1000));
    await query(
      'UPDATE GoogleCalendarConnections SET AccessToken = ?, TokenExpiresAt = ?, LastError = NULL, UpdatedAt = GETDATE() WHERE UserId = ?',
      [newAccessToken, newExpiresAt, safeInt(connectionRow.UserId)]
    );
    return newAccessToken;
  }

  const errMsg = res.error || 'Token refresh failed';
  if (res.json?.error === 'invalid_grant') {
    await query(
      'UPDATE GoogleCalendarConnections SET SyncEnabled = 0, LastError = ?, UpdatedAt = GETDATE() WHERE UserId = ?',
      ['Google access revoked or expired. Please reconnect.', safeInt(connectionRow.UserId)]
    );
  } else {
    await query(
      'UPDATE GoogleCalendarConnections SET LastError = ?, UpdatedAt = GETDATE() WHERE UserId = ?',
      [errMsg.slice(0, 490), safeInt(connectionRow.UserId)]
    );
  }
  return null;
}

async function gcalEnsureDedicatedCalendar(accessToken) {
  const listRes = await gcalHttpRequest(
    'GET',
    'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=writer',
    { Authorization: `Bearer ${accessToken}` },
    null,
    8000
  );

  if (listRes.status === 200 && Array.isArray(listRes.json?.items)) {
    for (const cal of listRes.json.items) {
      if (String(cal.summary || '').trim().toLowerCase() === 'bva tasks') {
        return { id: String(cal.id), name: String(cal.summary) };
      }
    }
  }

  const createRes = await gcalHttpRequest(
    'POST',
    'https://www.googleapis.com/calendar/v3/calendars',
    {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    JSON.stringify({
      summary: 'BVA Tasks',
      description: 'Tasks synchronized from BVA Drive Task Board'
    }),
    8000
  );

  if (createRes.status >= 200 && createRes.status < 300 && createRes.json?.id) {
    return {
      id: String(createRes.json.id),
      name: String(createRes.json.summary || 'BVA Tasks')
    };
  }
  return null;
}

async function gcalGetCompletedSectionIds() {
  const set = new Set(['Done', 'Completed']);
  try {
    const res = await query('SELECT Id FROM BoardSections WHERE IsCompletedSection = 1');
    for (const row of res.recordset || []) {
      if (row.Id) set.add(String(row.Id));
    }
  } catch (_) {
    // ignore
  }
  return Array.from(set);
}

async function gcalDeleteGoogleEventApi(accessToken, calendarId, eventId) {
  if (!accessToken || !calendarId || !eventId) return false;
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
    calendarId
  )}/events/${encodeURIComponent(eventId)}`;
  const res = await gcalHttpRequest('DELETE', url, { Authorization: `Bearer ${accessToken}` }, null, 6000);
  return (res.status >= 200 && res.status < 300) || res.status === 404 || res.status === 410;
}

async function gcalSyncTask(taskId) {
  try {
    await gcalEnsureSchema();
    const oauth = await gcalGetOAuthConfig();
    if (!oauth.enabled) return;

    const tid = String(taskId || '').trim();
    if (!tid) return;

    const taskRes = await query(
      `SELECT CAST(Id AS NVARCHAR(36)) as Id, Title, Description, Status, Priority, DueDate, CreatedByUserId, AssignedToUserId,
              CAST(ParentTaskId AS NVARCHAR(36)) as ParentTaskId, UpdatedAt
       FROM Tasks WHERE Id = ?`,
      [tid]
    );
    const task = taskRes.recordset?.[0];
    if (!task) return;

    const assigneeSet = new Set();
    if (task.AssignedToUserId) assigneeSet.add(safeInt(task.AssignedToUserId));

    const aRes = await query('SELECT UserId FROM TaskAssignments WHERE TaskId = ?', [tid]);
    for (const aRow of aRes.recordset || []) {
      const idNum = safeInt(aRow.UserId, 0);
      if (idNum > 0) assigneeSet.add(idNum);
    }
    const assigneeIds = Array.from(assigneeSet);
    const creatorId = safeInt(task.CreatedByUserId, 0);

    const existingMappings = new Map();
    const mRes = await query('SELECT * FROM TaskCalendarEvents WHERE TaskId = ?', [tid]);
    for (const mRow of mRes.recordset || []) {
      existingMappings.set(safeInt(mRow.UserId), mRow);
    }

    const completedIds = await gcalGetCompletedSectionIds();
    const isCompleted = gcalIsCompletedStatusValue(task.Status, completedIds);
    const dates = gcalFormatAllDayEventDates(task.DueDate);
    const shouldExistInCalendar = !isCompleted && dates !== null;

    const candidateSet = new Set([...assigneeIds]);
    if (creatorId > 0) candidateSet.add(creatorId);
    const candidateIds = Array.from(candidateSet);
    if (candidateIds.length === 0 && existingMappings.size === 0) return;

    const allLookupIds = Array.from(new Set([...candidateIds, ...existingMappings.keys()]));
    const placeholders = allLookupIds.map(() => '?').join(',');
    const connectionsByUser = new Map();
    const cRes = await query(
      `SELECT * FROM GoogleCalendarConnections WHERE UserId IN (${placeholders})`,
      allLookupIds
    );
    for (const cRow of cRes.recordset || []) {
      connectionsByUser.set(safeInt(cRow.UserId), cRow);
    }

    const eligibleUserIds = [];
    if (shouldExistInCalendar) {
      for (const uid of candidateIds) {
        const c = connectionsByUser.get(uid);
        if (!c || !c.SyncEnabled || !c.RefreshToken) continue;
        const scope = String(c.SyncScope || 'all').trim().toLowerCase();
        const isAssignee = assigneeSet.has(uid);
        const isCreator = uid === creatorId;
        if (scope === 'assigned' && !isAssignee) continue;
        if (isAssignee || isCreator) eligibleUserIds.push(uid);
      }
    }

    // 1. Delete events for users no longer eligible
    for (const [uid, mapping] of existingMappings.entries()) {
      if (!eligibleUserIds.includes(uid)) {
        const connRow = connectionsByUser.get(uid);
        if (connRow) {
          const token = await gcalGetValidAccessToken(connRow);
          if (token) {
            await gcalDeleteGoogleEventApi(token, mapping.CalendarId, mapping.GoogleEventId);
          }
        }
        await query('DELETE FROM TaskCalendarEvents WHERE Id = ?', [mapping.Id]);
      }
    }

    if (!shouldExistInCalendar || eligibleUserIds.length === 0) return;

    const payload = gcalBuildEventPayload(task);
    if (!payload) return;
    const targetHash = gcalComputeSyncHash(
      task.Title,
      task.Description,
      task.DueDate,
      task.Priority || 'Medium'
    );

    for (const uid of eligibleUserIds) {
      const connRow = connectionsByUser.get(uid);
      const targetCalId = String(connRow.CalendarId || 'primary');
      let mapping = existingMappings.get(uid) || null;

      if (
        mapping &&
        mapping.LastSyncedHash === targetHash &&
        mapping.SyncStatus === 'synced' &&
        mapping.CalendarId === targetCalId
      ) {
        continue;
      }

      const token = await gcalGetValidAccessToken(connRow);
      if (!token) {
        if (mapping) {
          await query(
            "UPDATE TaskCalendarEvents SET SyncStatus = 'error', LastError = ? WHERE Id = ?",
            ['OAuth token unavailable', mapping.Id]
          );
        }
        continue;
      }

      if (mapping && mapping.CalendarId !== targetCalId) {
        await gcalDeleteGoogleEventApi(token, mapping.CalendarId, mapping.GoogleEventId);
        await query('DELETE FROM TaskCalendarEvents WHERE Id = ?', [mapping.Id]);
        mapping = null;
      }

      const headers = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      };
      const jsonBody = JSON.stringify(payload);
      let res = null;

      if (mapping) {
        const patchUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          targetCalId
        )}/events/${encodeURIComponent(mapping.GoogleEventId)}`;
        res = await gcalHttpRequest('PATCH', patchUrl, headers, jsonBody, 6000);
        if (res.status === 404 || res.status === 410) {
          mapping = null;
        }
      }

      if (!mapping) {
        const insertUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          targetCalId
        )}/events`;
        res = await gcalHttpRequest('POST', insertUrl, headers, jsonBody, 6000);
      }

      if (res && res.status >= 200 && res.status < 300 && res.json?.id) {
        const eventId = String(res.json.id);
        const etag = String(res.json.etag || '');
        const htmlLink = String(res.json.htmlLink || '');

        await query(
          `IF EXISTS (SELECT 1 FROM TaskCalendarEvents WHERE TaskId = ? AND UserId = ?)
           BEGIN
               UPDATE TaskCalendarEvents
               SET CalendarId = ?, GoogleEventId = ?, GoogleEtag = ?, HtmlLink = ?, LastSyncedHash = ?, SyncStatus = 'synced', LastError = NULL, LastPushedAt = GETDATE()
               WHERE TaskId = ? AND UserId = ?
           END
           ELSE
           BEGIN
               INSERT INTO TaskCalendarEvents (TaskId, UserId, CalendarId, GoogleEventId, GoogleEtag, HtmlLink, LastSyncedHash, SyncStatus, LastPushedAt)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'synced', GETDATE())
           END`,
          [
            tid,
            uid,
            targetCalId,
            eventId,
            etag,
            htmlLink,
            targetHash,
            tid,
            uid,
            tid,
            uid,
            targetCalId,
            eventId,
            etag,
            htmlLink,
            targetHash
          ]
        );
      } else {
        const err = String(res?.error || 'Google Calendar API error').slice(0, 490);
        if (mapping) {
          await query(
            "UPDATE TaskCalendarEvents SET SyncStatus = 'error', LastError = ? WHERE Id = ?",
            [err, mapping.Id]
          );
        }
      }
    }
  } catch (err) {
    console.error('[gcalSyncTask failed]', err.message);
  }
}

async function gcalDeleteTaskEvents(taskId) {
  try {
    await gcalEnsureSchema();
    const oauth = await gcalGetOAuthConfig();
    if (!oauth.enabled) return;

    const tid = String(taskId || '').trim();
    if (!tid) return;

    const res = await query(
      'SELECT Id, UserId, CalendarId, GoogleEventId FROM TaskCalendarEvents WHERE TaskId = ?',
      [tid]
    );
    for (const row of res.recordset || []) {
      const connRow = await gcalGetConnection(safeInt(row.UserId));
      if (connRow && connRow.SyncEnabled) {
        const token = await gcalGetValidAccessToken(connRow);
        if (token) {
          await gcalDeleteGoogleEventApi(token, row.CalendarId, row.GoogleEventId);
        }
      }
    }
  } catch (err) {
    console.error('[gcalDeleteTaskEvents failed]', err.message);
  }
}

async function gcalSyncUser(userId, pushMissingTasks = true) {
  await gcalEnsureSchema();
  const oauth = await gcalGetOAuthConfig();
  if (!oauth.enabled) {
    return { error: 'Google Calendar integration is disabled by the administrator.', statusCode: 403 };
  }

  const uid = safeInt(userId);
  const connRow = await gcalGetConnection(uid);
  if (!connRow || !connRow.RefreshToken) {
    return { error: 'Google Calendar is not connected for this user.', statusCode: 400 };
  }
  if (!connRow.SyncEnabled) {
    return { error: 'Google Calendar sync is paused or requires reconnection.', statusCode: 400 };
  }

  const accessToken = await gcalGetValidAccessToken(connRow);
  if (!accessToken) {
    return {
      error: 'Unable to refresh Google access token. Please reconnect Google Calendar.',
      statusCode: 401
    };
  }

  const calendarId = String(connRow.CalendarId || 'primary');
  const calendarMode = String(connRow.CalendarMode || 'primary').trim().toLowerCase();
  let syncToken = String(connRow.SyncToken || '').trim();

  const pulled = { created: 0, updated: 0, unscheduled: 0 };
  let items = [];
  let nextSyncToken = null;
  let usedSyncToken = syncToken !== '';

  for (let attempt = 0; attempt < 2; attempt++) {
    items = [];
    let pageToken = null;
    let needFullReset = false;

    do {
      const params = new URLSearchParams({
        maxResults: '250',
        showDeleted: 'true',
        singleEvents: 'false'
      });
      if (usedSyncToken && syncToken !== '') {
        params.set('syncToken', syncToken);
      } else if (calendarMode === 'primary') {
        const minDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
        params.set('timeMin', minDate.toISOString());
      }
      if (pageToken) {
        params.set('pageToken', pageToken);
      }

      const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        calendarId
      )}/events?${params.toString()}`;
      const res = await gcalHttpRequest(
        'GET',
        url,
        { Authorization: `Bearer ${accessToken}` },
        null,
        12000
      );

      if (res.status === 410 && usedSyncToken) {
        syncToken = '';
        usedSyncToken = false;
        needFullReset = true;
        await query('UPDATE GoogleCalendarConnections SET SyncToken = NULL WHERE UserId = ?', [uid]);
        break;
      }

      if (res.status < 200 || res.status >= 300) {
        const errMsg = String(res.error || 'Failed to fetch Google Calendar events').slice(0, 490);
        await query(
          'UPDATE GoogleCalendarConnections SET LastError = ?, UpdatedAt = GETDATE() WHERE UserId = ?',
          [errMsg, uid]
        );
        return { error: errMsg, statusCode: 502 };
      }

      const json = res.json || {};
      if (Array.isArray(json.items)) {
        items.push(...json.items);
      }
      pageToken = json.nextPageToken || null;
      if (json.nextSyncToken) {
        nextSyncToken = String(json.nextSyncToken);
      }
    } while (pageToken);

    if (!needFullReset) break;
  }

  const completedIds = await gcalGetCompletedSectionIds();
  const tasksToPropagate = new Set();

  for (const event of items) {
    if (!event || !event.id) continue;

    const googleEventId = String(event.id);
    const eventStatus = String(event.status || 'confirmed').toLowerCase();
    const extTaskId = String(event?.extendedProperties?.private?.appTaskId || '').trim();

    let mRes = await query(
      `SELECT Id, CAST(TaskId AS NVARCHAR(36)) as TaskId, UserId, CalendarId, GoogleEventId, LastSyncedHash
       FROM TaskCalendarEvents WHERE UserId = ? AND GoogleEventId = ?`,
      [uid, googleEventId]
    );
    let mapping = mRes.recordset?.[0] || null;

    if (!mapping && extTaskId) {
      const mRes2 = await query(
        `SELECT Id, CAST(TaskId AS NVARCHAR(36)) as TaskId, UserId, CalendarId, GoogleEventId, LastSyncedHash
         FROM TaskCalendarEvents WHERE TaskId = ? AND UserId = ?`,
        [extTaskId, uid]
      );
      mapping = mRes2.recordset?.[0] || null;
    }

    const matchedTaskId = mapping ? String(mapping.TaskId).trim() : extTaskId;

    if (matchedTaskId) {
      const tRes = await query(
        `SELECT CAST(Id AS NVARCHAR(36)) as Id, Title, Description, Status, Priority, DueDate, UpdatedAt
         FROM Tasks WHERE Id = ?`,
        [matchedTaskId]
      );
      const task = tRes.recordset?.[0] || null;

      if (!task) {
        if (mapping) {
          await query('DELETE FROM TaskCalendarEvents WHERE Id = ?', [mapping.Id]);
        }
        continue;
      }

      if (eventStatus === 'cancelled') {
        if (mapping && task.DueDate !== null && !gcalIsCompletedStatusValue(task.Status, completedIds)) {
          await query('UPDATE Tasks SET DueDate = NULL, UpdatedAt = GETDATE() WHERE Id = ?', [
            matchedTaskId
          ]);
          await query('DELETE FROM TaskCalendarEvents WHERE Id = ?', [mapping.Id]);
          tasksToPropagate.add(matchedTaskId);
          pulled.unscheduled++;
        } else if (mapping) {
          await query('DELETE FROM TaskCalendarEvents WHERE Id = ?', [mapping.Id]);
        }
        continue;
      }

      const newTitle = String(event.summary || '').trim();
      const newDesc = String(event.description || '');
      const newDueDate = gcalExtractDueDateFromEvent(event);
      if (!newTitle) continue;

      const incomingHash = gcalComputeSyncHash(
        newTitle,
        newDesc,
        newDueDate,
        task.Priority || 'Medium'
      );
      const currentDbHash = gcalComputeSyncHash(
        task.Title,
        task.Description,
        task.DueDate,
        task.Priority || 'Medium'
      );

      if ((mapping && mapping.LastSyncedHash === incomingHash) || currentDbHash === incomingHash) {
        continue;
      }

      const googleUpdatedTs = event.updated ? Date.parse(String(event.updated)) : 0;
      const dbUpdatedTs = task.UpdatedAt instanceof Date ? task.UpdatedAt.getTime() : 0;
      if (dbUpdatedTs > 0 && googleUpdatedTs > 0 && dbUpdatedTs > googleUpdatedTs + 5000) {
        tasksToPropagate.add(matchedTaskId);
        continue;
      }

      await query(
        'UPDATE Tasks SET Title = ?, Description = ?, DueDate = ?, UpdatedAt = GETDATE() WHERE Id = ?',
        [newTitle, newDesc, newDueDate, matchedTaskId]
      );

      const etag = String(event.etag || '');
      const htmlLink = String(event.htmlLink || '');
      if (mapping) {
        await query(
          `UPDATE TaskCalendarEvents
           SET LastSyncedHash = ?, GoogleEtag = ?, HtmlLink = ?, SyncStatus = 'synced', LastError = NULL, LastPulledAt = GETDATE()
           WHERE Id = ?`,
          [incomingHash, etag, htmlLink, mapping.Id]
        );
      }
      tasksToPropagate.add(matchedTaskId);
      pulled.updated++;
    } else if (calendarMode === 'dedicated' && eventStatus === 'confirmed' && event.summary) {
      const newTitle = String(event.summary).trim();
      const newDesc = String(event.description || '');
      const newDueDate = gcalExtractDueDateFromEvent(event);

      const insRes = await query(
        `INSERT INTO Tasks (Title, Description, Status, Priority, DueDate, CreatedByUserId, AssignedToUserId, UpdatedAt)
         OUTPUT CAST(INSERTED.Id AS NVARCHAR(36)) as Id
         VALUES (?, ?, 'Pending', 'Medium', ?, ?, ?, GETDATE())`,
        [newTitle, newDesc, newDueDate, uid, uid]
      );
      const insRow = insRes.recordset?.[0];
      if (insRow?.Id) {
        const newTaskId = String(insRow.Id).trim();
        await query('INSERT INTO TaskAssignments (TaskId, UserId) VALUES (?, ?)', [newTaskId, uid]);

        const newHash = gcalComputeSyncHash(newTitle, newDesc, newDueDate, 'Medium');
        const etag = String(event.etag || '');
        const htmlLink = String(event.htmlLink || '');
        await query(
          `INSERT INTO TaskCalendarEvents (TaskId, UserId, CalendarId, GoogleEventId, GoogleEtag, HtmlLink, LastSyncedHash, SyncStatus, LastPulledAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'synced', GETDATE())`,
          [newTaskId, uid, calendarId, googleEventId, etag, htmlLink, newHash]
        );

        const patchUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          calendarId
        )}/events/${encodeURIComponent(googleEventId)}`;
        await gcalHttpRequest(
          'PATCH',
          patchUrl,
          {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          JSON.stringify({
            extendedProperties: {
              private: {
                appSource: 'bva-drive',
                appTaskId: newTaskId,
                appPriority: 'Medium'
              }
            }
          }),
          6000
        );
        pulled.created++;
      }
    }
  }

  for (const propTaskId of tasksToPropagate) {
    await gcalSyncTask(propTaskId);
  }

  let pushedCount = 0;
  if (pushMissingTasks) {
    const scope = String(connRow.SyncScope || 'all').trim().toLowerCase();
    const ownerClause =
      scope === 'assigned'
        ? '(t.AssignedToUserId = ? OR EXISTS (SELECT 1 FROM TaskAssignments ta WHERE ta.TaskId = t.Id AND ta.UserId = ?))'
        : '(t.CreatedByUserId = ? OR t.AssignedToUserId = ? OR EXISTS (SELECT 1 FROM TaskAssignments ta WHERE ta.TaskId = t.Id AND ta.UserId = ?))';
    const ownerParams = scope === 'assigned' ? [uid, uid] : [uid, uid, uid];
    const compPlaceholders = completedIds.map(() => '?').join(',');

    const pushRes = await query(
      `SELECT CAST(t.Id AS NVARCHAR(36)) as Id
       FROM Tasks t
       LEFT JOIN TaskCalendarEvents tce ON t.Id = tce.TaskId AND tce.UserId = ?
       WHERE ${ownerClause}
         AND t.DueDate IS NOT NULL
         AND t.Status NOT IN (${compPlaceholders})
         AND (tce.Id IS NULL OR tce.SyncStatus <> 'synced' OR tce.CalendarId <> ?)`,
      [uid, ...ownerParams, ...completedIds, calendarId]
    );
    for (const pRow of pushRes.recordset || []) {
      await gcalSyncTask(String(pRow.Id).trim());
      pushedCount++;
    }
  }

  const nowStr = formatDateTime(new Date());
  if (nextSyncToken !== null) {
    await query(
      'UPDATE GoogleCalendarConnections SET SyncToken = ?, LastSyncedAt = GETDATE(), LastError = NULL, UpdatedAt = GETDATE() WHERE UserId = ?',
      [nextSyncToken, uid]
    );
  } else {
    await query(
      'UPDATE GoogleCalendarConnections SET LastSyncedAt = GETDATE(), LastError = NULL, UpdatedAt = GETDATE() WHERE UserId = ?',
      [uid]
    );
  }

  return {
    status: 'success',
    pulled,
    pushed: pushedCount,
    lastSyncedAt: nowStr
  };
}

module.exports = {
  gcalFormatAllDayEventDates,
  gcalExtractDueDateFromEvent,
  gcalPriorityToColorId,
  gcalComputeSyncHash,
  gcalIsCompletedStatusValue,
  gcalBuildEventPayload,
  gcalEnsureSchema,
  gcalGetSetting,
  gcalSetSetting,
  gcalDefaultRedirectUri,
  gcalGetOAuthConfig,
  gcalHttpRequest,
  gcalGetConnection,
  gcalGetValidAccessToken,
  gcalEnsureDedicatedCalendar,
  gcalGetCompletedSectionIds,
  gcalDeleteGoogleEventApi,
  gcalSyncTask,
  gcalDeleteTaskEvents,
  gcalSyncUser
};
