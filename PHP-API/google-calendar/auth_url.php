<?php
// PHP-API/google-calendar/auth_url.php
include_once '../config/db.php';
include_once __DIR__ . '/GoogleCalendarService.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    echo json_encode(array('message' => 'Method not allowed.'));
    exit;
}

$user = gcalRequireAuthUser($conn);
$oauth = gcalGetOAuthConfig($conn);

if (!$oauth['enabled']) {
    http_response_code(403);
    echo json_encode(array('message' => 'Google Calendar integration is currently disabled by the administrator.'));
    exit;
}

if (!$oauth['configured']) {
    http_response_code(400);
    echo json_encode(array('message' => 'Google Calendar OAuth is not configured yet. Please ask an administrator to configure Client ID & Secret in Admin Dashboard.'));
    exit;
}

// Clean up expired state tokens
@sqlsrv_query($conn, "DELETE FROM GoogleOAuthStates WHERE ExpiresAt < GETDATE()");

$stateToken = bin2hex(random_bytes(32));
$originUrl = isset($_GET['origin']) ? trim((string)$_GET['origin']) : '';
if ($originUrl !== '' && !preg_match('#^https?://#i', $originUrl)) {
    $originUrl = '';
}
$expiresAt = (new DateTimeImmutable('+10 minutes'))->format('Y-m-d H:i:s');

$stmt = sqlsrv_query(
    $conn,
    "INSERT INTO GoogleOAuthStates (StateToken, UserId, OriginUrl, ExpiresAt) VALUES (?, ?, ?, ?)",
    array($stateToken, $user['id'], $originUrl, $expiresAt)
);

if ($stmt === false) {
    http_response_code(500);
    echo json_encode(array('message' => 'Failed to initialize OAuth state.', 'error' => sqlsrv_errors()));
    exit;
}

$scopes = array(
    'https://www.googleapis.com/auth/calendar',
    'https://www.googleapis.com/auth/userinfo.email'
);

$params = array(
    'client_id' => $oauth['clientId'],
    'redirect_uri' => $oauth['redirectUri'],
    'response_type' => 'code',
    'scope' => implode(' ', $scopes),
    'access_type' => 'offline',
    'prompt' => 'consent',
    'include_granted_scopes' => 'true',
    'state' => $stateToken
);

$authUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' . http_build_query($params);

echo json_encode(array(
    'status' => 'success',
    'authUrl' => $authUrl
));
?>
