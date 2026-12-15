<?php
include_once '../config/db.php';
include_once __DIR__ . '/webpush_crypto.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(array("message" => "Method not allowed."));
    exit;
}

webpushEnsureSchema($conn);

$data = json_decode(file_get_contents("php://input"), true);
$userId = isset($data['userId']) ? intval($data['userId']) : 0;
$action = isset($data['action']) ? trim((string)$data['action']) : 'subscribe';
$endpoint = isset($data['endpoint']) ? trim((string)$data['endpoint']) : '';

if ($userId <= 0 || $endpoint === '') {
    http_response_code(400);
    echo json_encode(array("message" => "Valid userId and endpoint are required."));
    exit;
}

$endpointHash = hash('sha256', $endpoint);

if ($action === 'unsubscribe') {
    $sql = "UPDATE PushSubscriptions SET IsActive = 0 WHERE UserId = ? AND EndpointHash = ?";
    $stmt = sqlsrv_query($conn, $sql, array($userId, $endpointHash));
    if ($stmt === false) {
        http_response_code(500);
        echo json_encode(array("error" => sqlsrv_errors()));
        exit;
    }
    echo json_encode(array("status" => "success", "message" => "Unsubscribed successfully."));
    exit;
}

$p256dh = isset($data['keys']['p256dh']) ? trim((string)$data['keys']['p256dh']) : '';
$auth = isset($data['keys']['auth']) ? trim((string)$data['keys']['auth']) : '';
$contentEncoding = isset($data['contentEncoding']) && !empty($data['contentEncoding']) ? trim((string)$data['contentEncoding']) : 'aes128gcm';
$userAgent = isset($data['userAgent']) ? substr(trim((string)$data['userAgent']), 0, 300) : substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 300);
$deviceLabel = isset($data['deviceLabel']) ? substr(trim((string)$data['deviceLabel']), 0, 120) : 'Browser';

if ($p256dh === '' || $auth === '') {
    http_response_code(400);
    echo json_encode(array("message" => "Subscription keys (p256dh, auth) are required."));
    exit;
}

$sql = "IF EXISTS (SELECT 1 FROM PushSubscriptions WHERE UserId = ? AND EndpointHash = ?)
        BEGIN
            UPDATE PushSubscriptions
            SET Endpoint = ?, P256dh = ?, Auth = ?, ContentEncoding = ?, UserAgent = ?, DeviceLabel = ?, IsActive = 1, LastError = NULL
            WHERE UserId = ? AND EndpointHash = ?
        END
        ELSE
        BEGIN
            INSERT INTO PushSubscriptions (UserId, Endpoint, EndpointHash, P256dh, Auth, ContentEncoding, UserAgent, DeviceLabel, IsActive, CreatedAt)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, GETDATE())
        END";

$params = array(
    $userId, $endpointHash,
    $endpoint, $p256dh, $auth, $contentEncoding, $userAgent, $deviceLabel,
    $userId, $endpointHash,
    $userId, $endpoint, $endpointHash, $p256dh, $auth, $contentEncoding, $userAgent, $deviceLabel
);

$stmt = sqlsrv_query($conn, $sql, $params);
if ($stmt === false) {
    http_response_code(500);
    echo json_encode(array("error" => sqlsrv_errors()));
    exit;
}

// Ensure this browser endpoint is only active for the currently signed-in account
@sqlsrv_query($conn, "UPDATE PushSubscriptions SET IsActive = 0 WHERE EndpointHash = ? AND UserId <> ?", array($endpointHash, $userId));

echo json_encode(array("status" => "success", "message" => "Push subscription saved."));
?>
