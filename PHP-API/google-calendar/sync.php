<?php
// PHP-API/google-calendar/sync.php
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
$pushMissing = isset($data['pushMissing']) ? (bool)$data['pushMissing'] : true;

$result = gcalSyncUser($conn, $user['id'], $pushMissing);

if (isset($result['error'])) {
    http_response_code($result['statusCode'] ?? 400);
    echo json_encode(array(
        'status' => 'error',
        'message' => $result['error']
    ));
    exit;
}

echo json_encode($result);
?>
