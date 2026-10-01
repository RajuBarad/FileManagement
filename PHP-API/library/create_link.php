<?php
// PHP-API/library/create_link.php
header("Content-Type: application/json; charset=UTF-8");

include_once '../config/db.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$data = json_decode(file_get_contents("php://input"));

if (empty($data->title) || empty($data->externalUrl)) {
    http_response_code(400);
    echo json_encode(["status" => "error", "message" => "Title and Web Link URL are required."]);
    exit;
}

$title = trim($data->title);
$url = trim($data->externalUrl);
// Ensure http or https prefix
if (!preg_match("~^(?:f|ht)tps?://~i", $url)) {
    $url = "https://" . $url;
}

$description = !empty($data->description) ? trim($data->description) : null;
$category = !empty($data->category) ? trim($data->category) : 'Web Links';
$tags = !empty($data->tags) ? trim($data->tags) : null;
$userId = !empty($data->userId) ? intval($data->userId) : null;
$userName = !empty($data->userName) ? trim($data->userName) : null;

$sql = "INSERT INTO LibraryItems (
    Title, Description, ItemType, Category, ExternalUrl, Tags,
    UploadedByUserId, UploadedByName, CreatedAt, UpdatedAt
) VALUES (?, ?, 'link', ?, ?, ?, ?, ?, GETDATE(), GETDATE())";

$params = [
    $title,
    $description,
    $category,
    $url,
    $tags,
    $userId,
    $userName
];

$stmt = sqlsrv_query($conn, $sql, $params);
if ($stmt === false) {
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => "Failed to save link to library.", "error" => sqlsrv_errors()]);
    exit;
}

http_response_code(201);
echo json_encode([
    "status" => "success",
    "message" => "Web resource link added to library successfully."
]);
?>
