<?php
include_once '../config/db.php';
include_once __DIR__ . '/webpush_crypto.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    echo json_encode(array("message" => "Method not allowed."));
    exit;
}

try {
    $keys = webpushGetOrCreateVapidKeys($conn);
    echo json_encode(array(
        "status" => "success",
        "publicKey" => $keys['publicKey']
    ));
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(array(
        "status" => "error",
        "message" => $e->getMessage()
    ));
}
?>
