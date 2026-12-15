<?php
include_once '../config/db.php';
include_once __DIR__ . '/helper.php';
include_once '../auth/user_helpers.php';
include_once '../services/ActivityLogger.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(array("message" => "Method not allowed."));
    exit;
}

webpushEnsureSchema($conn);

$data = json_decode(file_get_contents("php://input"), true);
$requesterId = isset($_SERVER['HTTP_X_USER_ID']) ? intval($_SERVER['HTTP_X_USER_ID']) : (isset($data['senderUserId']) ? intval($data['senderUserId']) : 0);

if ($requesterId <= 0) {
    http_response_code(401);
    echo json_encode(array("message" => "Unauthorized."));
    exit;
}

$title = isset($data['title']) ? trim((string)$data['title']) : '';
$message = isset($data['message']) ? trim((string)$data['message']) : '';
$targetMode = isset($data['targetMode']) ? trim((string)$data['targetMode']) : 'all'; // self | all | selected | admins | hierarchy
$actionUrl = isset($data['actionUrl']) && trim((string)$data['actionUrl']) !== '' ? trim((string)$data['actionUrl']) : '/dashboard';
$notifType = isset($data['type']) && trim((string)$data['type']) !== '' ? trim((string)$data['type']) : 'Broadcast';

if ($title === '' || $message === '') {
    http_response_code(400);
    echo json_encode(array("message" => "Title and message are required."));
    exit;
}

// Self-test notification allowed for any authenticated user
if ($targetMode === 'self') {
    $pushRes = null;
    $id = createNotification($conn, $requesterId, $title, $message, 'Test', null, null, $actionUrl, $requesterId, true, $pushRes);
    echo json_encode(array(
        "status" => "success",
        "message" => "Test notification sent.",
        "deliveredUsers" => $id ? 1 : 0,
        "pushSent" => isset($pushRes['sent']) ? (int)$pushRes['sent'] : 0,
        "pushFailed" => isset($pushRes['failed']) ? (int)$pushRes['failed'] : 0,
        "pushError" => isset($pushRes['lastError']) ? $pushRes['lastError'] : null
    ));
    exit;
}

// Verify admin role for broadcasts
$authSql = "SELECT Id, Role FROM Users WHERE Id = ?";
$authStmt = sqlsrv_query($conn, $authSql, array($requesterId));
$authRow = $authStmt ? sqlsrv_fetch_array($authStmt, SQLSRV_FETCH_ASSOC) : null;
if (!$authRow || strtolower(trim((string)$authRow['Role'])) !== 'admin') {
    http_response_code(403);
    echo json_encode(array("message" => "Access denied. Only administrators can broadcast notifications."));
    exit;
}

$targetUserIds = array();
if ($targetMode === 'selected') {
    if (!empty($data['targetUserIds']) && is_array($data['targetUserIds'])) {
        foreach ($data['targetUserIds'] as $uid) {
            $uidInt = intval($uid);
            if ($uidInt > 0) $targetUserIds[] = $uidInt;
        }
    }
} else if ($targetMode === 'admins') {
    $uStmt = sqlsrv_query($conn, "SELECT Id FROM Users WHERE LOWER(Role) = 'admin'");
    if ($uStmt) {
        while ($r = sqlsrv_fetch_array($uStmt, SQLSRV_FETCH_ASSOC)) {
            $targetUserIds[] = intval($r['Id']);
        }
    }
} else if ($targetMode === 'hierarchy') {
    $desc = getUserDescendantIds($conn, $requesterId);
    foreach ($desc as $dId) {
        $targetUserIds[] = intval($dId);
    }
} else {
    $uStmt = sqlsrv_query($conn, "SELECT Id FROM Users");
    if ($uStmt) {
        while ($r = sqlsrv_fetch_array($uStmt, SQLSRV_FETCH_ASSOC)) {
            $targetUserIds[] = intval($r['Id']);
        }
    }
}

$targetUserIds = array_values(array_unique(array_filter($targetUserIds, function($v) { return $v > 0; })));
if (empty($targetUserIds)) {
    http_response_code(400);
    echo json_encode(array("message" => "No target users matched the selected audience."));
    exit;
}

$deliveredCount = 0;
$totalPushSent = 0;
$totalPushFailed = 0;
$firstPushError = null;
foreach ($targetUserIds as $uid) {
    $pushRes = null;
    $nid = createNotification($conn, $uid, $title, $message, $notifType, null, null, $actionUrl, $requesterId, true, $pushRes);
    if ($nid !== null) {
        $deliveredCount++;
    }
    if (is_array($pushRes)) {
        $totalPushSent += isset($pushRes['sent']) ? (int)$pushRes['sent'] : 0;
        $totalPushFailed += isset($pushRes['failed']) ? (int)$pushRes['failed'] : 0;
        if ($firstPushError === null && !empty($pushRes['lastError'])) {
            $firstPushError = $pushRes['lastError'];
        }
    }
}

$pushDeviceCount = 0;
$placeholders = implode(',', array_fill(0, count($targetUserIds), '?'));
$devSql = "SELECT COUNT(*) as Cnt FROM PushSubscriptions WHERE IsActive = 1 AND UserId IN ($placeholders)";
$devStmt = sqlsrv_query($conn, $devSql, $targetUserIds);
if ($devStmt && $devRow = sqlsrv_fetch_array($devStmt, SQLSRV_FETCH_ASSOC)) {
    $pushDeviceCount = (int)$devRow['Cnt'];
}

logUserActivity($conn, $requesterId, 'Notifications', 'Send Broadcast', $title, null, "Sent '$title' to $deliveredCount user(s) ($pushDeviceCount active push device(s), pushSent=$totalPushSent, pushFailed=$totalPushFailed)");

echo json_encode(array(
    "status" => "success",
    "message" => "Notification delivered to $deliveredCount user(s).",
    "deliveredUsers" => $deliveredCount,
    "activePushDevices" => $pushDeviceCount,
    "pushSent" => $totalPushSent,
    "pushFailed" => $totalPushFailed,
    "pushError" => $firstPushError
));
?>
