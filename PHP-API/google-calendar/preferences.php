<?php
// PHP-API/google-calendar/preferences.php
include_once '../config/db.php';
include_once __DIR__ . '/GoogleCalendarService.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(array('message' => 'Method not allowed.'));
    exit;
}

$data = json_decode(file_get_contents('php://input'), true);
if (!is_array($data)) $data = array();

$user = gcalRequireAuthUser($conn, $data);
$oauth = gcalGetOAuthConfig($conn);
if (!$oauth['enabled']) {
    http_response_code(403);
    echo json_encode(array('message' => 'Google Calendar integration is currently disabled by the administrator.'));
    exit;
}
$connRow = gcalGetConnection($conn, $user['id']);

if (!$connRow || empty($connRow['RefreshToken'])) {
    http_response_code(400);
    echo json_encode(array('message' => 'Google Calendar is not connected.'));
    exit;
}

$calendarMode = isset($data['calendarMode']) ? strtolower(trim((string)$data['calendarMode'])) : (string)$connRow['CalendarMode'];
if (!in_array($calendarMode, array('primary', 'dedicated'), true)) {
    $calendarMode = 'primary';
}

$syncScope = isset($data['syncScope']) ? strtolower(trim((string)$data['syncScope'])) : (string)$connRow['SyncScope'];
if (!in_array($syncScope, array('all', 'assigned'), true)) {
    $syncScope = 'all';
}

$syncEnabled = isset($data['syncEnabled']) ? (bool)$data['syncEnabled'] : (bool)$connRow['SyncEnabled'];

$calendarId = (string)$connRow['CalendarId'];
$calendarName = (string)($connRow['CalendarName'] ?: 'Primary Calendar');
$modeChanged = ($calendarMode !== strtolower((string)$connRow['CalendarMode']));
$scopeChanged = ($syncScope !== strtolower((string)($connRow['SyncScope'] ?? 'all')));

if ($modeChanged) {
    $accessToken = gcalGetValidAccessToken($conn, $connRow);
    if (!$accessToken) {
        http_response_code(401);
        echo json_encode(array('message' => 'Google OAuth token expired. Please reconnect Google Calendar.'));
        exit;
    }

    if ($calendarMode === 'dedicated') {
        $dedicated = gcalEnsureDedicatedCalendar($conn, $user['id'], $accessToken);
        if (!$dedicated) {
            http_response_code(502);
            echo json_encode(array('message' => 'Failed to create or locate "BVA Tasks" calendar in your Google account.'));
            exit;
        }
        $calendarId = $dedicated['id'];
        $calendarName = $dedicated['name'];
    } else {
        $calendarId = 'primary';
        $calendarName = 'Primary Calendar';
    }
}

$sql = "UPDATE GoogleCalendarConnections
        SET CalendarMode = ?, CalendarId = ?, CalendarName = ?, SyncScope = ?, SyncEnabled = ?, " . ($modeChanged ? "SyncToken = NULL, " : "") . "UpdatedAt = GETDATE()
        WHERE UserId = ?";
sqlsrv_query($conn, $sql, array(
    $calendarMode,
    $calendarId,
    $calendarName,
    $syncScope,
    $syncEnabled ? 1 : 0,
    $user['id']
));

// Run sync so tasks move/re-sync cleanly under new settings
$syncResult = null;
if ($syncEnabled) {
    if ($scopeChanged) {
        $mappedStmt = sqlsrv_query($conn, "SELECT CAST(TaskId AS NVARCHAR(36)) as TaskId FROM TaskCalendarEvents WHERE UserId = ?", array($user['id']));
        if ($mappedStmt) {
            while ($mRow = sqlsrv_fetch_array($mappedStmt, SQLSRV_FETCH_ASSOC)) {
                gcalSyncTask($conn, trim((string)$mRow['TaskId']));
            }
        }
    }
    $syncResult = gcalSyncUser($conn, $user['id'], true);
}

echo json_encode(array(
    'status' => 'success',
    'calendarMode' => $calendarMode,
    'calendarId' => $calendarId,
    'calendarName' => $calendarName,
    'syncScope' => $syncScope,
    'syncEnabled' => $syncEnabled,
    'syncResult' => $syncResult
));
?>
