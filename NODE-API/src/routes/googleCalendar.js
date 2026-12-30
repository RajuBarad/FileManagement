const crypto = require('crypto');
const express = require('express');
const { query } = require('../config/db');
const {
  registerBoth,
  asyncHandler,
  apiBaseUrl,
  formatDateTime,
  escapeHtml,
  isValidHttpUrl,
  safeInt
} = require('../utils/helpers');
const { requireAuthUser, requireAdminUser } = require('../middleware/auth');
const { logUserActivity } = require('../services/activityLogger');
const {
  gcalEnsureSchema,
  gcalGetSetting,
  gcalSetSetting,
  gcalGetOAuthConfig,
  gcalHttpRequest,
  gcalGetConnection,
  gcalGetValidAccessToken,
  gcalEnsureDedicatedCalendar,
  gcalDeleteGoogleEventApi,
  gcalSyncTask,
  gcalSyncUser
} = require('../services/googleCalendar');

const router = express.Router();

function renderCallbackPage(res, success, message, email = '', originUrl = '') {
  const payloadJson = JSON.stringify({
    type: 'GCAL_OAUTH_RESULT',
    success: Boolean(success),
    message: String(message),
    email: String(email)
  });
  const safeTitle = success ? 'Google Calendar Connected' : 'Google Calendar Connection Failed';
  const safeMsg = escapeHtml(message);
  const safeEmail = escapeHtml(email);
  const fallbackUrl = originUrl ? `${originUrl.replace(/\/+$/, '')}/#/tasks` : '';
  const safeFallback = escapeHtml(fallbackUrl);
  const badgeColor = success ? '#16a34a' : '#dc2626';
  const badgeBg = success ? '#dcfce7' : '#fee2e2';

  res.setHeader('Content-Type', 'text/html; charset=UTF-8');
  return res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 16px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px; max-width: 420px; width: 100%; text-align: center; box-shadow: 0 10px 25px rgba(15,23,42,0.08); }
    .badge { display: inline-block; padding: 6px 14px; border-radius: 999px; font-size: 13px; font-weight: 700; color: ${badgeColor}; background: ${badgeBg}; margin-bottom: 14px; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    p { font-size: 14px; color: #475569; margin: 0 0 18px; line-height: 1.5; }
    .btn { display: inline-block; background: #2563eb; color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 10px; font-size: 14px; font-weight: 600; border: none; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${safeTitle}</div>
    <h1>${success ? (safeEmail ? `Connected as ${safeEmail}` : 'Connected!') : 'Connection Error'}</h1>
    <p>${safeMsg}</p>
    ${safeFallback ? `<a class="btn" href="${safeFallback}">Return to Tasks</a>` : `<button class="btn" onclick="window.close()">Close Window</button>`}
  </div>
  <script>
    (function() {
      var payload = ${payloadJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, '*');
          setTimeout(function() { window.close(); }, 600);
        }
      } catch (e) {}
    })();
  </script>
</body>
</html>`);
}

// GET /google-calendar/admin_config(.php)
registerBoth(
  router,
  'get',
  '/admin_config',
  asyncHandler(async (req, res) => {
    await gcalEnsureSchema();
    const user = await requireAuthUser(req, res);
    if (!user) return;

    const cfg = await gcalGetOAuthConfig(apiBaseUrl(req));
    if (user.role === 'admin') {
      const secret = cfg.clientSecret;
      let maskedSecret = '';
      if (secret) {
        maskedSecret =
          secret.length > 8
            ? '*'.repeat(secret.length - 4) + secret.slice(-4)
            : '*'.repeat(secret.length);
      }
      return res.json({
        status: 'success',
        enabled: cfg.enabled,
        configured: cfg.configured,
        clientId: cfg.clientId,
        hasClientSecret: Boolean(secret),
        maskedClientSecret: maskedSecret,
        redirectUri: cfg.redirectUri,
        defaultRedirectUri: cfg.defaultRedirectUri
      });
    }

    return res.json({
      status: 'success',
      enabled: cfg.enabled,
      configured: cfg.configured,
      redirectUri: cfg.redirectUri
    });
  })
);

// POST /google-calendar/admin_config(.php)
registerBoth(
  router,
  'post',
  '/admin_config',
  asyncHandler(async (req, res) => {
    await gcalEnsureSchema();
    const admin = await requireAdminUser(req, res);
    if (!admin) return;

    const data = req.body && typeof req.body === 'object' ? req.body : {};
    const toggleOnly = Boolean(data.toggleOnly);
    const hasEnabled = Object.prototype.hasOwnProperty.call(data, 'enabled');
    const enabledVal = hasEnabled ? (data.enabled ? '1' : '0') : null;
    const baseUrl = apiBaseUrl(req);

    if (toggleOnly && hasEnabled) {
      await gcalSetSetting('google_calendar_enabled', enabledVal);
      await logUserActivity(
        admin.id,
        'Tasks',
        'Toggle Google Calendar Integration',
        'Google Calendar Integration',
        null,
        `${enabledVal === '1' ? 'Enabled' : 'Disabled'} Google Calendar integration`,
        null,
        null,
        req
      );
      const updated = await gcalGetOAuthConfig(baseUrl);
      return res.json({
        status: 'success',
        enabled: updated.enabled,
        configured: updated.configured,
        clientId: updated.clientId,
        hasClientSecret: Boolean(updated.clientSecret),
        redirectUri: updated.redirectUri,
        defaultRedirectUri: updated.defaultRedirectUri,
        message: updated.enabled
          ? 'Google Calendar integration enabled.'
          : 'Google Calendar integration disabled.'
      });
    }

    const clientId = String(data.clientId || '').trim();
    const clientSecret = String(data.clientSecret || '').trim();
    const redirectUri = String(data.redirectUri || '').trim();

    if (!clientId) {
      return res.status(400).json({ message: 'Google OAuth Client ID is required.' });
    }

    const existingSecret = (await gcalGetSetting('google_oauth_client_secret', '')).trim();
    if (!clientSecret && !existingSecret) {
      return res.status(400).json({ message: 'Google OAuth Client Secret is required.' });
    }

    await gcalSetSetting('google_oauth_client_id', clientId);
    if (clientSecret) {
      await gcalSetSetting('google_oauth_client_secret', clientSecret);
    }
    await gcalSetSetting('google_oauth_redirect_uri', redirectUri);
    if (hasEnabled) {
      await gcalSetSetting('google_calendar_enabled', enabledVal);
    }

    await logUserActivity(
      admin.id,
      'Tasks',
      'Update Google Calendar OAuth Config',
      'Google Calendar Integration',
      null,
      'Updated Google Calendar OAuth client configuration',
      null,
      null,
      req
    );

    const updated = await gcalGetOAuthConfig(baseUrl);
    return res.json({
      status: 'success',
      enabled: updated.enabled,
      configured: updated.configured,
      clientId: updated.clientId,
      hasClientSecret: Boolean(updated.clientSecret),
      redirectUri: updated.redirectUri,
      defaultRedirectUri: updated.defaultRedirectUri,
      message: 'Google Calendar OAuth configuration saved.'
    });
  })
);

// GET /google-calendar/auth_url(.php)
registerBoth(
  router,
  'get',
  '/auth_url',
  asyncHandler(async (req, res) => {
    const user = await requireAuthUser(req, res);
    if (!user) return;

    const oauth = await gcalGetOAuthConfig(apiBaseUrl(req));
    if (!oauth.enabled) {
      return res
        .status(403)
        .json({ message: 'Google Calendar integration is currently disabled by the administrator.' });
    }
    if (!oauth.configured) {
      return res.status(400).json({
        message:
          'Google Calendar OAuth is not configured yet. Please ask an administrator to configure Client ID & Secret in Admin Dashboard.'
      });
    }

    try {
      await query('DELETE FROM GoogleOAuthStates WHERE ExpiresAt < GETDATE()');
    } catch (_) {
      // ignore cleanup failure
    }

    const stateToken = crypto.randomBytes(32).toString('hex');
    let originUrl = String(req.query.origin || '').trim();
    if (originUrl && !isValidHttpUrl(originUrl)) originUrl = '';
    const expiresAt = formatDateTime(new Date(Date.now() + 10 * 60 * 1000));

    await query(
      'INSERT INTO GoogleOAuthStates (StateToken, UserId, OriginUrl, ExpiresAt) VALUES (?, ?, ?, ?)',
      [stateToken, user.id, originUrl, expiresAt]
    );

    const params = new URLSearchParams({
      client_id: oauth.clientId,
      redirect_uri: oauth.redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/userinfo.email',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state: stateToken
    });

    return res.json({
      status: 'success',
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
    });
  })
);

// GET /google-calendar/oauth_callback(.php)
registerBoth(
  router,
  'get',
  '/oauth_callback',
  asyncHandler(async (req, res) => {
    await gcalEnsureSchema();

    if (req.query.error) {
      return renderCallbackPage(res, false, `Authorization was cancelled or denied: ${req.query.error}`);
    }

    const code = String(req.query.code || '').trim();
    const state = String(req.query.state || '').trim();
    if (!code || !state) {
      return renderCallbackPage(res, false, 'Missing authorization code or state parameter.');
    }

    const stateRes = await query(
      'SELECT StateToken, UserId, OriginUrl, ExpiresAt FROM GoogleOAuthStates WHERE StateToken = ?',
      [state]
    );
    const stateRow = stateRes.recordset?.[0];

    try {
      await query('DELETE FROM GoogleOAuthStates WHERE StateToken = ?', [state]);
    } catch (_) {
      // ignore
    }

    if (!stateRow) {
      return renderCallbackPage(
        res,
        false,
        'Invalid or already used OAuth state token. Please try connecting again.'
      );
    }

    const originUrl = String(stateRow.OriginUrl || '');
    if (stateRow.ExpiresAt instanceof Date && stateRow.ExpiresAt.getTime() < Date.now()) {
      return renderCallbackPage(
        res,
        false,
        'OAuth session expired. Please try connecting again.',
        '',
        originUrl
      );
    }

    const userId = safeInt(stateRow.UserId);
    const oauth = await gcalGetOAuthConfig(apiBaseUrl(req));
    if (!oauth.enabled) {
      return renderCallbackPage(
        res,
        false,
        'Google Calendar integration is currently disabled by the administrator.',
        '',
        originUrl
      );
    }
    if (!oauth.configured) {
      return renderCallbackPage(
        res,
        false,
        'Google OAuth credentials are not configured on the server.',
        '',
        originUrl
      );
    }

    const tokenRes = await gcalHttpRequest(
      'POST',
      'https://oauth2.googleapis.com/token',
      { 'Content-Type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({
        code,
        client_id: oauth.clientId,
        client_secret: oauth.clientSecret,
        redirect_uri: oauth.redirectUri,
        grant_type: 'authorization_code'
      }).toString(),
      12000
    );

    if (tokenRes.status !== 200 || !tokenRes.json?.access_token) {
      return renderCallbackPage(
        res,
        false,
        tokenRes.error || 'Failed to exchange authorization code for tokens.',
        '',
        originUrl
      );
    }

    const accessToken = String(tokenRes.json.access_token);
    let refreshToken = String(tokenRes.json.refresh_token || '');
    const expiresIn = Math.max(60, safeInt(tokenRes.json.expires_in, 3600));
    const tokenExpiresAt = formatDateTime(new Date(Date.now() + expiresIn * 1000));

    const existingConn = await gcalGetConnection(userId);
    if (!refreshToken && existingConn?.RefreshToken) {
      refreshToken = String(existingConn.RefreshToken);
    }
    if (!refreshToken) {
      return renderCallbackPage(
        res,
        false,
        'Google did not return a refresh token. Please remove app access in your Google Account security settings and reconnect.',
        '',
        originUrl
      );
    }

    let googleEmail = '';
    const userInfoRes = await gcalHttpRequest(
      'GET',
      'https://www.googleapis.com/oauth2/v2/userinfo',
      { Authorization: `Bearer ${accessToken}` },
      null,
      8000
    );
    if (userInfoRes.status === 200 && userInfoRes.json?.email) {
      googleEmail = String(userInfoRes.json.email);
    }

    const calendarId = existingConn ? String(existingConn.CalendarId) : 'primary';
    const calendarName = existingConn ? String(existingConn.CalendarName) : 'Primary Calendar';
    const calendarMode = existingConn ? String(existingConn.CalendarMode) : 'primary';
    const syncScope = existingConn ? String(existingConn.SyncScope) : 'all';

    await query(
      `IF EXISTS (SELECT 1 FROM GoogleCalendarConnections WHERE UserId = ?)
       BEGIN
           UPDATE GoogleCalendarConnections
           SET GoogleEmail = ?, AccessToken = ?, RefreshToken = ?, TokenExpiresAt = ?, SyncEnabled = 1, LastError = NULL, UpdatedAt = GETDATE()
           WHERE UserId = ?
       END
       ELSE
       BEGIN
           INSERT INTO GoogleCalendarConnections (UserId, GoogleEmail, CalendarId, CalendarName, CalendarMode, SyncScope, AccessToken, RefreshToken, TokenExpiresAt, SyncEnabled)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
       END`,
      [
        userId,
        googleEmail,
        accessToken,
        refreshToken,
        tokenExpiresAt,
        userId,
        userId,
        googleEmail,
        calendarId,
        calendarName,
        calendarMode,
        syncScope,
        accessToken,
        refreshToken,
        tokenExpiresAt
      ]
    );

    await logUserActivity(
      userId,
      'Tasks',
      'Connect Google Calendar',
      googleEmail || 'Google Calendar',
      userId,
      `Connected Google Calendar (${googleEmail})`,
      null,
      null,
      req
    );

    await gcalSyncUser(userId, true);

    return renderCallbackPage(
      res,
      true,
      'Your tasks will now stay synchronized with Google Calendar. You can close this window.',
      googleEmail,
      originUrl
    );
  })
);

// GET /google-calendar/status(.php)
registerBoth(
  router,
  'get',
  '/status',
  asyncHandler(async (req, res) => {
    const user = await requireAuthUser(req, res);
    if (!user) return;

    const oauth = await gcalGetOAuthConfig(apiBaseUrl(req));
    const connRow = await gcalGetConnection(user.id);

    let syncedCount = 0;
    if (connRow) {
      const cRes = await query(
        "SELECT COUNT(*) as Cnt FROM TaskCalendarEvents WHERE UserId = ? AND SyncStatus = 'synced'",
        [user.id]
      );
      syncedCount = safeInt(cRes.recordset?.[0]?.Cnt, 0);
    }

    return res.json({
      status: 'success',
      enabled: oauth.enabled,
      configured: oauth.configured,
      connected: Boolean(connRow && connRow.RefreshToken),
      googleEmail: connRow?.GoogleEmail || null,
      calendarId: connRow?.CalendarId || 'primary',
      calendarName: connRow?.CalendarName || 'Primary Calendar',
      calendarMode: connRow?.CalendarMode || 'primary',
      syncScope: connRow?.SyncScope || 'all',
      syncEnabled: connRow ? Boolean(connRow.SyncEnabled) : false,
      lastSyncedAt: connRow ? formatDateTime(connRow.LastSyncedAt) : null,
      lastError: connRow?.LastError || null,
      syncedTaskCount: syncedCount
    });
  })
);

// POST /google-calendar/preferences(.php)
registerBoth(
  router,
  'post',
  '/preferences',
  asyncHandler(async (req, res) => {
    const user = await requireAuthUser(req, res);
    if (!user) return;

    const oauth = await gcalGetOAuthConfig(apiBaseUrl(req));
    if (!oauth.enabled) {
      return res
        .status(403)
        .json({ message: 'Google Calendar integration is currently disabled by the administrator.' });
    }

    const connRow = await gcalGetConnection(user.id);
    if (!connRow || !connRow.RefreshToken) {
      return res.status(400).json({ message: 'Google Calendar is not connected.' });
    }

    const data = req.body && typeof req.body === 'object' ? req.body : {};
    let calendarMode = String(data.calendarMode || connRow.CalendarMode || 'primary')
      .trim()
      .toLowerCase();
    if (!['primary', 'dedicated'].includes(calendarMode)) calendarMode = 'primary';

    let syncScope = String(data.syncScope || connRow.SyncScope || 'all')
      .trim()
      .toLowerCase();
    if (!['all', 'assigned'].includes(syncScope)) syncScope = 'all';

    const syncEnabled =
      data.syncEnabled !== undefined ? Boolean(data.syncEnabled) : Boolean(connRow.SyncEnabled);

    let calendarId = String(connRow.CalendarId || 'primary');
    let calendarName = String(connRow.CalendarName || 'Primary Calendar');
    const modeChanged = calendarMode !== String(connRow.CalendarMode || 'primary').toLowerCase();
    const scopeChanged = syncScope !== String(connRow.SyncScope || 'all').toLowerCase();

    if (modeChanged) {
      const accessToken = await gcalGetValidAccessToken(connRow);
      if (!accessToken) {
        return res
          .status(401)
          .json({ message: 'Google OAuth token expired. Please reconnect Google Calendar.' });
      }
      if (calendarMode === 'dedicated') {
        const dedicated = await gcalEnsureDedicatedCalendar(accessToken);
        if (!dedicated) {
          return res.status(502).json({
            message: 'Failed to create or locate "BVA Tasks" calendar in your Google account.'
          });
        }
        calendarId = dedicated.id;
        calendarName = dedicated.name;
      } else {
        calendarId = 'primary';
        calendarName = 'Primary Calendar';
      }
    }

    await query(
      `UPDATE GoogleCalendarConnections
       SET CalendarMode = ?, CalendarId = ?, CalendarName = ?, SyncScope = ?, SyncEnabled = ?,
           ${modeChanged ? 'SyncToken = NULL,' : ''}
           UpdatedAt = GETDATE()
       WHERE UserId = ?`,
      [calendarMode, calendarId, calendarName, syncScope, syncEnabled ? 1 : 0, user.id]
    );

    let syncResult = null;
    if (syncEnabled) {
      if (scopeChanged) {
        const mappedRes = await query(
          'SELECT CAST(TaskId AS NVARCHAR(36)) as TaskId FROM TaskCalendarEvents WHERE UserId = ?',
          [user.id]
        );
        for (const mRow of mappedRes.recordset || []) {
          await gcalSyncTask(String(mRow.TaskId).trim());
        }
      }
      syncResult = await gcalSyncUser(user.id, true);
    }

    return res.json({
      status: 'success',
      calendarMode,
      calendarId,
      calendarName,
      syncScope,
      syncEnabled,
      syncResult
    });
  })
);

// POST /google-calendar/sync(.php)
registerBoth(
  router,
  'post',
  '/sync',
  asyncHandler(async (req, res) => {
    const user = await requireAuthUser(req, res);
    if (!user) return;

    const pushMissing = req.body?.pushMissing !== undefined ? Boolean(req.body.pushMissing) : true;
    const result = await gcalSyncUser(user.id, pushMissing);
    if (result.error) {
      return res.status(result.statusCode || 400).json({ status: 'error', message: result.error });
    }
    return res.json(result);
  })
);

// POST /google-calendar/disconnect(.php)
registerBoth(
  router,
  'post',
  '/disconnect',
  asyncHandler(async (req, res) => {
    const user = await requireAuthUser(req, res);
    if (!user) return;

    const removeEvents = Boolean(req.body?.removeEvents);
    const connRow = await gcalGetConnection(user.id);
    if (connRow) {
      if (removeEvents) {
        const accessToken = await gcalGetValidAccessToken(connRow);
        if (accessToken) {
          const mRes = await query(
            'SELECT CalendarId, GoogleEventId FROM TaskCalendarEvents WHERE UserId = ?',
            [user.id]
          );
          for (const mRow of mRes.recordset || []) {
            await gcalDeleteGoogleEventApi(accessToken, mRow.CalendarId, mRow.GoogleEventId);
          }
        }
      }

      const tokenToRevoke = connRow.RefreshToken || connRow.AccessToken || '';
      if (tokenToRevoke) {
        await gcalHttpRequest(
          'POST',
          'https://oauth2.googleapis.com/revoke',
          { 'Content-Type': 'application/x-www-form-urlencoded' },
          new URLSearchParams({ token: tokenToRevoke }).toString(),
          5000
        ).catch(() => {});
      }

      await query('DELETE FROM TaskCalendarEvents WHERE UserId = ?', [user.id]);
      await query('DELETE FROM GoogleCalendarConnections WHERE UserId = ?', [user.id]);

      await logUserActivity(
        user.id,
        'Tasks',
        'Disconnect Google Calendar',
        connRow.GoogleEmail || 'Google Calendar',
        user.id,
        'Disconnected Google Calendar',
        null,
        null,
        req
      );
    }

    return res.json({ status: 'success', message: 'Google Calendar disconnected.' });
  })
);

module.exports = router;
