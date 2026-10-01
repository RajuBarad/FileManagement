<?php
// PHP-API/library/delete.php
header("Content-Type: application/json; charset=UTF-8");

include_once '../config/db.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$data = json_decode(file_get_contents("php://input"));
$id = isset($data->id) ? intval($data->id) : (isset($_GET['id']) ? intval($_GET['id']) : 0);

if ($id <= 0) {
    http_response_code(400);
    echo json_encode(["status" => "error", "message" => "Valid item ID is required."]);
    exit;
}

// Find item to remove physical files
$getSql = "SELECT FilePath, FilesJson FROM LibraryItems WHERE Id = ?";
$getStmt = sqlsrv_query($conn, $getSql, [$id]);
if ($getStmt && $row = sqlsrv_fetch_array($getStmt, SQLSRV_FETCH_ASSOC)) {
    if (!empty($row['FilePath'])) {
        $realPath = "../" . ltrim($row['FilePath'], "/\\");
        if (file_exists($realPath)) {
            @unlink($realPath);
        }
    }
    if (!empty($row['FilesJson'])) {
        $attachments = json_decode($row['FilesJson'], true);
        if (is_array($attachments)) {
            foreach ($attachments as $att) {
                if (!empty($att['filePath'])) {
                    $attReal = "../" . ltrim($att['filePath'], "/\\");
                    if (file_exists($attReal)) {
                        @unlink($attReal);
                    }
                }
            }
        }
    }
}

$sql = "DELETE FROM LibraryItems WHERE Id = ?";
$stmt = sqlsrv_query($conn, $sql, [$id]);

if ($stmt === false) {
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => "Failed to delete library item.", "error" => sqlsrv_errors()]);
    exit;
}

echo json_encode(["status" => "success", "message" => "Library item deleted successfully."]);
?>
