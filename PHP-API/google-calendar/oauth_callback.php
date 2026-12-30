<?php
// PHP-API/google-calendar/oauth_callback.php
include_once '../config/db.php';
include_once __DIR__ . '/GoogleCalendarService.php';
include_once '../services/ActivityLogger.php';

header("Content-Type: text/html; charset=UTF-8");
gcalEnsureSchema($conn);

function gcalRenderCallbackPage($success, $message, $email = '', $originUrl = '') {
    $payloadJson = json_encode(array(
        'type' => 'GCAL_OAUTH_RESULT',
        'success' => (bool)$success,
        'message' => (string)$message,
        'email' => (string)$email
    ));
    $safeTitle = $success ? 'Google Calendar Connected' : 'Google Calendar Connection Failed';
    $safeMsg = htmlspecialchars($message, ENT_QUOTES, 'UTF-8');
    $safeEmail = htmlspecialchars($email, ENT_QUOTES, 'UTF-8');
    $fallbackUrl = $originUrl !== '' ? rtrim($originUrl, '/') . '/#/tasks' : '';
    $safeFallback = htmlspecialchars($fallbackUrl, ENT_QUOTES, 'UTF-8');
    $badgeColor = $success ? '#16a34a' : '#dc2626';
    $badgeBg = $success ? '#dcfce7' : '#fee2e2';

    echo "<!DOCTYPE html>
<html lang=\"en\">
<head>
  <meta charset=\"UTF-8\">
  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">
  <title>{$safeTitle}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 16px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px; max-width: 420px; width: 100%; text-align: center; box-shadow: 0 10px 25px rgba(15,23,42,0.08); }
    .badge { display: inline-block; padding: 6px 14px; border-radius: 999px; font-size: 13px; font-weight: 700; color: {$badgeColor}; background: {$badgeBg}; margin-bottom: 14px; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    p { font-size: 14px; color: #475569; margin: 0 0 18px; line-height: 1.5; }
    .btn { display: inline-block; background: #2563eb; color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 10px; font-size: 14px; font-weight: 600; border: none; cursor: pointer; }
  </style>
</head>
<body>
  <div class=\"card\">
    <div class=\"badge\">{$safeTitle}</div>
    <h1>" . ($success ? ($safeEmail ? "Connected as {$safeEmail}" : "Connected!") : "Connection Error") . "</h1>
    <p>{$safeMsg}</p>
    " . ($safeFallback !== '' ? "<a class=\"btn\" href=\"{$safeFallback}\">Return to Tasks</a>" : "<button class=\"btn\" onclick=\"window.close()\">Close Window</button>") . "
  </div>
  <script>
    (function() {
      var payload = {$payloadJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, '*');
          setTimeout(function() { window.close(); }, 600);
        }
      } catch (e) {}
    })();
  </script>
</body>
</html>";
    exit;
}

if (isset($_GET['error'])) {
    gcalRenderCallbackPage(false, 'Authorization was cancelled or denied: ' . (string)$_GET['error']);
}

$code = isset($_GET['code']) ? trim((string)$_GET['code']) : '';
$state = isset($_GET['state']) ? trim((string)$_GET['state']) : '';

if ($code === '' || $state === '') {
    gcalRenderCallbackPage(false, 'Missing authorization code or state parameter.');
}

$stateStmt = sqlsrv_query(
    $conn,
    "SELECT StateToken, UserId, OriginUrl, ExpiresAt FROM GoogleOAuthStates WHERE StateToken = ?",
    array($state)
);
$stateRow = $stateStmt ? sqlsrv_fetch_array($stateStmt, SQLSRV_FETCH_ASSOC) : null;

// Consume state token immediately
@sqlsrv_query($conn, "DELETE FROM GoogleOAuthStates WHERE StateToken = ?", array($state));

if (!$stateRow) {
    gcalRenderCallbackPage(false, 'Invalid or already used OAuth state token. Please try connecting again.');
}

$expiresAt = $stateRow['ExpiresAt'] ?? null;
if ($expiresAt instanceof DateTimeInterface && $expiresAt < new DateTimeImmutable()) {
    gcalRenderCallbackPage(false, 'OAuth session expired. Please try connecting again.', '', (string)($stateRow['OriginUrl'] ?? ''));
}

$userId = intval($stateRow['UserId']);
$originUrl = (string)($stateRow['OriginUrl'] ?? '');
$oauth = gcalGetOAuthConfig($conn);

if (!$oauth['enabled']) {
    gcalRenderCallbackPage(false, 'Google Calendar integration is currently disabled by the administrator.', '', $originUrl);
}

if (!$oauth['configured']) {
    gcalRenderCallbackPage(false, 'Google OAuth credentials are not configured on the server.', '', $originUrl);
}

// Exchange authorization code for tokens
$tokenRes = gcalHttpRequest(
    'POST',
    'https://oauth2.googleapis.com/token',
    array('Content-Type: application/x-www-form-urlencoded'),
    http_build_query(array(
        'code' => $code,
        'client_id' => $oauth['clientId'],
        'client_secret' => $oauth['clientSecret'],
        'redirect_uri' => $oauth['redirectUri'],
        'grant_type' => 'authorization_code'
    )),
    12
);

if ($tokenRes['status'] !== 200 || empty($tokenRes['json']['access_token'])) {
    $err = $tokenRes['error'] ?: 'Failed to exchange authorization code for tokens.';
    gcalRenderCallbackPage(false, $err, '', $originUrl);
}

$accessToken = (string)$tokenRes['json']['access_token'];
$refreshToken = isset($tokenRes['json']['refresh_token']) ? (string)$tokenRes['json']['refresh_token'] : '';
$expiresIn = max(60, intval($tokenRes['json']['expires_in'] ?? 3600));
$tokenExpiresAt = (new DateTimeImmutable('+' . $expiresIn . ' seconds'))->format('Y-m-d H:i:s');

// Preserve existing refresh token if Google didn't re-issue one
$existingConn = gcalGetConnection($conn, $userId);
if ($refreshToken === '' && $existingConn && !empty($existingConn['RefreshToken'])) {
    $refreshToken = (string)$existingConn['RefreshToken'];
}

if ($refreshToken === '') {
    gcalRenderCallbackPage(false, 'Google did not return a refresh token. Please remove app access in your Google Account security settings and reconnect.', '', $originUrl);
}

// Fetch user's Google email
$googleEmail = '';
$userInfoRes = gcalHttpRequest(
    'GET',
    'https://www.googleapis.com/oauth2/v2/userinfo',
    array('Authorization: Bearer ' . $accessToken),
    null,
    8
);
if ($userInfoRes['status'] === 200 && !empty($userInfoRes['json']['email'])) {
    $googleEmail = (string)$userInfoRes['json']['email'];
}

$calendarId = $existingConn ? (string)$existingConn['CalendarId'] : 'primary';
$calendarName = $existingConn ? (string)$existingConn['CalendarName'] : 'Primary Calendar';
$calendarMode = $existingConn ? (string)$existingConn['CalendarMode'] : 'primary';
$syncScope = $existingConn ? (string)$existingConn['SyncScope'] : 'all';

$upsertSql = "IF EXISTS (SELECT 1 FROM GoogleCalendarConnections WHERE UserId = ?)
              BEGIN
                  UPDATE GoogleCalendarConnections
                  SET GoogleEmail = ?, AccessToken = ?, RefreshToken = ?, TokenExpiresAt = ?, SyncEnabled = 1, LastError = NULL, UpdatedAt = GETDATE()
                  WHERE UserId = ?
              END
              ELSE
              BEGIN
                  INSERT INTO GoogleCalendarConnections (UserId, GoogleEmail, CalendarId, CalendarName, CalendarMode, SyncScope, AccessToken, RefreshToken, TokenExpiresAt, SyncEnabled)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
              END";

$upsertStmt = sqlsrv_query($conn, $upsertSql, array(
    $userId,
    $googleEmail, $accessToken, $refreshToken, $tokenExpiresAt, $userId,
    $userId, $googleEmail, $calendarId, $calendarName, $calendarMode, $syncScope, $accessToken, $refreshToken, $tokenExpiresAt
));

if ($upsertStmt === false) {
    gcalRenderCallbackPage(false, 'Failed to save Google Calendar connection in database.', '', $originUrl);
}

logUserActivity(
    $conn,
    $userId,
    'Tasks',
    'Connect Google Calendar',
    $googleEmail ?: 'Google Calendar',
    $userId,
    "Connected Google Calendar ($googleEmail)"
);

// Trigger initial sync (seed syncToken + push existing active tasks with DueDate)
gcalSyncUser($conn, $userId, true);

gcalRenderCallbackPage(
    true,
    'Your tasks will now stay synchronized with Google Calendar. You can close this window.',
    $googleEmail,
    $originUrl
);
?>
