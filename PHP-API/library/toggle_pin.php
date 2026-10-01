<?php
// PHP-API/library/toggle_pin.php
header("Content-Type: application/json; charset=UTF-8");

include_once '../config/db.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$data = json_decode(file_get_contents("php://input"));
$id = isset($data->id) ? intval($data->id) : 0;

if ($id <= 0) {
    http_response_code(400);
    echo json_encode(["status" => "error", "message" => "Valid item ID is required."]);
    exit;
}

$sql = "UPDATE LibraryItems SET IsPinned = CASE WHEN IsPinned = 1 THEN 0 ELSE 1 END, UpdatedAt = GETDATE() WHERE Id = ?";
$stmt = sqlsrv_query($conn, $sql, [$id]);

if ($stmt === false) {
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => "Failed to toggle pin state.", "error" => sqlsrv_errors()]);
    exit;
}

// Return new state
$checkSql = "SELECT IsPinned FROM LibraryItems WHERE Id = ?";
$checkStmt = sqlsrv_query($conn, $checkSql, [$id]);
$isPinned = false;
if ($checkStmt && $row = sqlsrv_fetch_array($checkStmt, SQLSRV_FETCH_ASSOC)) {
    $isPinned = (bool)$row['IsPinned'];
}

echo json_encode(["status" => "success", "isPinned" => $isPinned, "message" => $isPinned ? "Item pinned to top" : "Item unpinned"]);
?>
