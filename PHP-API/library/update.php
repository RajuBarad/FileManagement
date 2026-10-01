<?php
// PHP-API/library/update.php
header("Content-Type: application/json; charset=UTF-8");

include_once '../config/db.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$data = json_decode(file_get_contents("php://input"));

if (empty($data->id) || empty($data->title)) {
    http_response_code(400);
    echo json_encode(["status" => "error", "message" => "Item ID and Title are required."]);
    exit;
}

$id = intval($data->id);
$title = trim($data->title);
$description = !empty($data->description) ? trim($data->description) : null;
$category = !empty($data->category) ? trim($data->category) : 'General';
$tags = !empty($data->tags) ? trim($data->tags) : null;

$url = null;
if (isset($data->externalUrl) && trim($data->externalUrl) !== '') {
    $url = trim($data->externalUrl);
    if (!preg_match("~^(?:f|ht)tps?://~i", $url)) {
        $url = "https://" . $url;
    }
}

$sql = "UPDATE LibraryItems SET 
    Title = ?,
    Description = ?,
    Category = ?,
    Tags = ?,
    ExternalUrl = COALESCE(?, ExternalUrl),
    UpdatedAt = GETDATE()
WHERE Id = ?";

$stmt = sqlsrv_query($conn, $sql, [$title, $description, $category, $tags, $url, $id]);

if ($stmt === false) {
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => "Failed to update library item.", "error" => sqlsrv_errors()]);
    exit;
}

echo json_encode(["status" => "success", "message" => "Library item updated successfully."]);
?>
