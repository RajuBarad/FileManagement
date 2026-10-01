<?php
// PHP-API/library/list.php
header("Content-Type: application/json; charset=UTF-8");

include_once '../config/db.php';

$search = isset($_GET['search']) ? trim($_GET['search']) : '';
$type = isset($_GET['type']) ? trim($_GET['type']) : 'all';
$category = isset($_GET['category']) ? trim($_GET['category']) : '';

$whereClauses = [];
$params = [];

if ($type !== '' && $type !== 'all') {
    $whereClauses[] = "LOWER(ItemType) = LOWER(?)";
    $params[] = $type;
}

if ($category !== '' && $category !== 'all') {
    $whereClauses[] = "LOWER(LTRIM(RTRIM(Category))) = LOWER(LTRIM(RTRIM(?)))";
    $params[] = $category;
}

if ($search !== '') {
    $whereClauses[] = "(Title LIKE ? OR Description LIKE ? OR Tags LIKE ? OR FileName LIKE ? OR ExternalUrl LIKE ? OR UploadedByName LIKE ?)";
    $like = "%" . $search . "%";
    $params[] = $like;
    $params[] = $like;
    $params[] = $like;
    $params[] = $like;
    $params[] = $like;
    $params[] = $like;
}

$whereSql = "";
if (!empty($whereClauses)) {
    $whereSql = "WHERE " . implode(" AND ", $whereClauses);
}

// Fetch list
$sql = "SELECT Id, Title, Description, ItemType, Category, FilePath, FileName, FileSize,
               FileExtension, FilesJson, ExternalUrl, Tags, IsPinned, UploadedByUserId, UploadedByName,
               CreatedAt, UpdatedAt
        FROM LibraryItems
        $whereSql
        ORDER BY IsPinned DESC, CreatedAt DESC";

$stmt = sqlsrv_query($conn, $sql, $params);

if ($stmt === false) {
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => "Database error.", "error" => sqlsrv_errors()]);
    exit;
}

$items = [];
while ($row = sqlsrv_fetch_array($stmt, SQLSRV_FETCH_ASSOC)) {
    $files = [];
    if (!empty($row['FilesJson'])) {
        $decoded = json_decode($row['FilesJson'], true);
        if (is_array($decoded)) {
            $files = $decoded;
        }
    }
    // Fallback if FilesJson was null or empty but FilePath exists
    if (empty($files) && !empty($row['FilePath'])) {
        $files[] = [
            'fileName' => $row['FileName'] ?: basename($row['FilePath']),
            'filePath' => $row['FilePath'],
            'fileSize' => $row['FileSize'] ? (int)$row['FileSize'] : null,
            'fileExtension' => $row['FileExtension'],
            'itemType' => $row['ItemType']
        ];
    }

    $items[] = [
        "id" => (int)$row['Id'],
        "title" => $row['Title'],
        "description" => $row['Description'],
        "itemType" => $row['ItemType'],
        "category" => $row['Category'] ?: 'General',
        "filePath" => $row['FilePath'],
        "fileName" => $row['FileName'],
        "fileSize" => $row['FileSize'] ? (int)$row['FileSize'] : null,
        "fileExtension" => $row['FileExtension'],
        "files" => $files,
        "filesCount" => count($files),
        "externalUrl" => $row['ExternalUrl'],
        "tags" => $row['Tags'],
        "isPinned" => (bool)$row['IsPinned'],
        "uploadedByUserId" => $row['UploadedByUserId'] ? (int)$row['UploadedByUserId'] : null,
        "uploadedByName" => $row['UploadedByName'],
        "createdAt" => $row['CreatedAt'] ? $row['CreatedAt']->format('Y-m-d H:i:s') : null,
        "updatedAt" => $row['UpdatedAt'] ? $row['UpdatedAt']->format('Y-m-d H:i:s') : null
    ];
}

// Fetch overall counts for filters & badges
$countsSql = "SELECT 
    COUNT(*) as totalCount,
    SUM(CASE WHEN ItemType = 'pdf' THEN 1 ELSE 0 END) as pdfCount,
    SUM(CASE WHEN ItemType = 'doc' THEN 1 ELSE 0 END) as docCount,
    SUM(CASE WHEN ItemType = 'image' THEN 1 ELSE 0 END) as imageCount,
    SUM(CASE WHEN ItemType = 'link' THEN 1 ELSE 0 END) as linkCount
FROM LibraryItems";

$countsStmt = sqlsrv_query($conn, $countsSql);
$stats = [
    "total" => 0,
    "pdf" => 0,
    "doc" => 0,
    "image" => 0,
    "link" => 0
];
if ($countsStmt && $cRow = sqlsrv_fetch_array($countsStmt, SQLSRV_FETCH_ASSOC)) {
    $stats["total"] = (int)($cRow['totalCount'] ?? 0);
    $stats["pdf"] = (int)($cRow['pdfCount'] ?? 0);
    $stats["doc"] = (int)($cRow['docCount'] ?? 0);
    $stats["image"] = (int)($cRow['imageCount'] ?? 0);
    $stats["link"] = (int)($cRow['linkCount'] ?? 0);
}

// Fetch distinct categories
$catSql = "SELECT DISTINCT Category FROM LibraryItems WHERE Category IS NOT NULL AND LTRIM(RTRIM(Category)) != '' ORDER BY Category ASC";
$catStmt = sqlsrv_query($conn, $catSql);
$categories = [];
if ($catStmt) {
    while ($cRow = sqlsrv_fetch_array($catStmt, SQLSRV_FETCH_ASSOC)) {
        if (!empty($cRow['Category'])) {
            $categories[] = $cRow['Category'];
        }
    }
}

echo json_encode([
    "status" => "success",
    "stats" => $stats,
    "categories" => $categories,
    "data" => $items
]);
?>
