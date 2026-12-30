<?php
// PHP-API/google-calendar/disconnect.php
include_once '../config/db.php';
include_once __DIR__ . '/GoogleCalendarService.php';
include_once '../services/ActivityLogger.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(array('message' => 'Method not allowed.'));
    exit;
}

$data = json_decode(file_get_contents('php://input'), true);
if (!is_array($data)) $data = array();

$user = gcalRequireAuthUser($conn, $data);
$removeEvents = !empty($data['removeEvents']);

$connRow = gcalGetConnection($conn, $user['id']);
if ($connRow) {
    if ($removeEvents) {
        $accessToken = gcalGetValidAccessToken($conn, $connRow);
        if ($accessToken) {
            $mStmt = sqlsrv_query($conn, "SELECT CalendarId, GoogleEventId FROM TaskCalendarEvents WHERE UserId = ?", array($user['id']));
            if ($mStmt) {
                while ($mRow = sqlsrv_fetch_array($mStmt, SQLSRV_FETCH_ASSOC)) {
                    gcalDeleteGoogleEventApi($accessToken, $mRow['CalendarId'], $mRow['GoogleEventId']);
                }
            }
        }
    }

    // Best-effort revoke refresh/access token at Google
    $tokenToRevoke = !empty($connRow['RefreshToken']) ? $connRow['RefreshToken'] : ($connRow['AccessToken'] ?? '');
    if ($tokenToRevoke !== '') {
        @gcalHttpRequest(
            'POST',
            'https://oauth2.googleapis.com/revoke',
            array('Content-Type: application/x-www-form-urlencoded'),
            http_build_query(array('token' => $tokenToRevoke)),
            5
        );
    }

    sqlsrv_query($conn, "DELETE FROM TaskCalendarEvents WHERE UserId = ?", array($user['id']));
    sqlsrv_query($conn, "DELETE FROM GoogleCalendarConnections WHERE UserId = ?", array($user['id']));

    logUserActivity(
        $conn,
        $user['id'],
        'Tasks',
        'Disconnect Google Calendar',
        $connRow['GoogleEmail'] ?: 'Google Calendar',
        $user['id'],
        'Disconnected Google Calendar'
    );
}

echo json_encode(array(
    'status' => 'success',
    'message' => 'Google Calendar disconnected.'
));
?>
