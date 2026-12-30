<?php
// PHP-API/google-calendar/status.php
include_once '../config/db.php';
include_once __DIR__ . '/GoogleCalendarService.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    echo json_encode(array('message' => 'Method not allowed.'));
    exit;
}

$user = gcalRequireAuthUser($conn);
$oauth = gcalGetOAuthConfig($conn);
$connRow = gcalGetConnection($conn, $user['id']);

$syncedCount = 0;
if ($connRow) {
    $cStmt = sqlsrv_query(
        $conn,
        "SELECT COUNT(*) as Cnt FROM TaskCalendarEvents WHERE UserId = ? AND SyncStatus = 'synced'",
        array($user['id'])
    );
    if ($cStmt && $cRow = sqlsrv_fetch_array($cStmt, SQLSRV_FETCH_ASSOC)) {
        $syncedCount = intval($cRow['Cnt']);
    }
}

$lastSyncedAt = null;
if ($connRow && isset($connRow['LastSyncedAt']) && $connRow['LastSyncedAt'] instanceof DateTimeInterface) {
    $lastSyncedAt = $connRow['LastSyncedAt']->format('Y-m-d H:i:s');
}

echo json_encode(array(
    'status' => 'success',
    'enabled' => $oauth['enabled'],
    'configured' => $oauth['configured'],
    'connected' => ($connRow !== null && !empty($connRow['RefreshToken'])),
    'googleEmail' => $connRow ? ($connRow['GoogleEmail'] ?? null) : null,
    'calendarId' => $connRow ? ($connRow['CalendarId'] ?? 'primary') : 'primary',
    'calendarName' => $connRow ? ($connRow['CalendarName'] ?? 'Primary Calendar') : 'Primary Calendar',
    'calendarMode' => $connRow ? ($connRow['CalendarMode'] ?? 'primary') : 'primary',
    'syncScope' => $connRow ? ($connRow['SyncScope'] ?? 'all') : 'all',
    'syncEnabled' => $connRow ? (bool)$connRow['SyncEnabled'] : false,
    'lastSyncedAt' => $lastSyncedAt,
    'lastError' => $connRow ? ($connRow['LastError'] ?? null) : null,
    'syncedTaskCount' => $syncedCount
));
?>
