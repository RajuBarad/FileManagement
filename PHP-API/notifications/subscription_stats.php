<?php
include_once '../config/db.php';
include_once __DIR__ . '/webpush_crypto.php';
include_once '../auth/user_helpers.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    echo json_encode(array("message" => "Method not allowed."));
    exit;
}

webpushEnsureSchema($conn);
ensureUsersFullNameColumn($conn);

$requesterId = isset($_SERVER['HTTP_X_USER_ID']) ? intval($_SERVER['HTTP_X_USER_ID']) : (isset($_GET['userId']) ? intval($_GET['userId']) : 0);
if ($requesterId <= 0) {
    http_response_code(401);
    echo json_encode(array("message" => "Unauthorized."));
    exit;
}

$authStmt = sqlsrv_query($conn, "SELECT Role FROM Users WHERE Id = ?", array($requesterId));
$authRow = $authStmt ? sqlsrv_fetch_array($authStmt, SQLSRV_FETCH_ASSOC) : null;
if (!$authRow || strtolower(trim((string)$authRow['Role'])) !== 'admin') {
    http_response_code(403);
    echo json_encode(array("message" => "Access denied."));
    exit;
}

$totalUsers = 0;
$subscribedUsers = 0;
$activeDevices = 0;

$uStmt = sqlsrv_query($conn, "SELECT COUNT(*) as Cnt FROM Users");
if ($uStmt && $r = sqlsrv_fetch_array($uStmt, SQLSRV_FETCH_ASSOC)) $totalUsers = (int)$r['Cnt'];

$sStmt = sqlsrv_query($conn, "SELECT COUNT(DISTINCT UserId) as SubUsers, COUNT(*) as Devices FROM PushSubscriptions WHERE IsActive = 1");
if ($sStmt && $r = sqlsrv_fetch_array($sStmt, SQLSRV_FETCH_ASSOC)) {
    $subscribedUsers = (int)$r['SubUsers'];
    $activeDevices = (int)$r['Devices'];
}

$cuDisplay = userDisplayNameSql('cu');
$recentSql = "SELECT TOP 10
                MIN(n.Id) as Id,
                n.Title,
                n.Message,
                n.Type,
                n.ActionUrl,
                {$cuDisplay} as SenderName,
                COUNT(DISTINCT n.UserId) as RecipientCount,
                MAX(n.CreatedAt) as SentAt
              FROM Notifications n
              LEFT JOIN Users cu ON n.CreatedByUserId = cu.Id
              WHERE n.Type IN ('Broadcast', 'Announcement')
              GROUP BY n.Title, n.Message, n.Type, n.ActionUrl, {$cuDisplay}, CONVERT(VARCHAR(16), n.CreatedAt, 120)
              ORDER BY MAX(n.CreatedAt) DESC";

$recentBroadcasts = array();
$rStmt = sqlsrv_query($conn, $recentSql);
if ($rStmt !== false) {
    while ($row = sqlsrv_fetch_array($rStmt, SQLSRV_FETCH_ASSOC)) {
        $recentBroadcasts[] = array(
            'id' => (int)$row['Id'],
            'title' => $row['Title'],
            'message' => $row['Message'],
            'type' => $row['Type'],
            'actionUrl' => $row['ActionUrl'],
            'senderName' => $row['SenderName'] ?: 'Admin',
            'recipientCount' => (int)$row['RecipientCount'],
            'sentAt' => $row['SentAt'] instanceof DateTime ? $row['SentAt']->format('Y-m-d H:i:s') : $row['SentAt']
        );
    }
}

echo json_encode(array(
    "status" => "success",
    "totalUsers" => $totalUsers,
    "subscribedUsers" => $subscribedUsers,
    "activeDevices" => $activeDevices,
    "recentBroadcasts" => $recentBroadcasts
));
?>
