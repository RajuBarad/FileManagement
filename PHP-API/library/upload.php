<?php
// PHP-API/library/upload.php
header("Content-Type: application/json; charset=UTF-8");

include_once '../config/db.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// Function to normalize $_FILES structure (both single and multiple files[])
function getUploadedFilesList() {
    $files = [];
    
    if (empty($_FILES)) {
        return $files;
    }

    foreach ($_FILES as $inputKey => $f) {
        if (is_array($f['name'])) {
            $cnt = count($f['name']);
            for ($i = 0; $i < $cnt; $i++) {
                if ($f['error'][$i] === UPLOAD_ERR_OK && !empty($f['name'][$i])) {
                    $files[] = [
                        'name' => $f['name'][$i],
                        'type' => $f['type'][$i] ?? '',
                        'tmp_name' => $f['tmp_name'][$i],
                        'error' => $f['error'][$i],
                        'size' => $f['size'][$i]
                    ];
                }
            }
        } else if (isset($f['error']) && $f['error'] === UPLOAD_ERR_OK && !empty($f['name'])) {
            $files[] = $f;
        }
    }

    return $files;
}

$uploadedFiles = getUploadedFilesList();

if (empty($uploadedFiles)) {
    http_response_code(400);
    echo json_encode(["status" => "error", "message" => "No valid files received for upload."]);
    exit;
}

$customTitle = !empty($_POST['title']) ? trim($_POST['title']) : '';
$description = !empty($_POST['description']) ? trim($_POST['description']) : null;
$category = !empty($_POST['category']) ? trim($_POST['category']) : 'General';
$tags = !empty($_POST['tags']) ? trim($_POST['tags']) : null;
$userId = !empty($_POST['userId']) ? intval($_POST['userId']) : null;
$userName = !empty($_POST['userName']) ? trim($_POST['userName']) : null;

$targetDir = "../uploads/library/";
if (!is_dir($targetDir)) {
    mkdir($targetDir, 0777, true);
}

$imageExts = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'];
$docExts = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf', 'odt'];

$savedAttachments = [];
$totalSize = 0;
$movedFiles = [];
$typeCounts = ['pdf' => 0, 'image' => 0, 'doc' => 0];

foreach ($uploadedFiles as $file) {
    $rawName = $file['name'];
    $ext = strtolower(pathinfo($rawName, PATHINFO_EXTENSION));

    $fileType = 'doc';
    if ($ext === 'pdf') {
        $fileType = 'pdf';
    } elseif (in_array($ext, $imageExts)) {
        $fileType = 'image';
    } elseif (in_array($ext, $docExts)) {
        $fileType = 'doc';
    }
    if (isset($typeCounts[$fileType])) {
        $typeCounts[$fileType]++;
    }

    $safeFileName = preg_replace('/[^a-zA-Z0-9_\.-]/', '_', basename($rawName));
    $uniqueName = time() . "_" . uniqid() . "_" . $safeFileName;
    $targetFilePath = $targetDir . $uniqueName;
    $dbFilePath = "uploads/library/" . $uniqueName;

    if (move_uploaded_file($file['tmp_name'], $targetFilePath)) {
        $fileSize = filesize($targetFilePath);
        $totalSize += $fileSize;
        $movedFiles[] = $targetFilePath;

        $savedAttachments[] = [
            'fileName' => $rawName,
            'filePath' => $dbFilePath,
            'fileSize' => $fileSize,
            'fileExtension' => $ext,
            'itemType' => $fileType
        ];
    }
}

if (empty($savedAttachments)) {
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => "Failed to upload any of the selected files."]);
    exit;
}

// Decide overall ItemType
$primaryFile = $savedAttachments[0];
$overallItemType = 'doc';
if ($typeCounts['pdf'] > 0 && $typeCounts['image'] === 0 && $typeCounts['doc'] === 0) {
    $overallItemType = 'pdf';
} elseif ($typeCounts['image'] > 0 && $typeCounts['pdf'] === 0 && $typeCounts['doc'] === 0) {
    $overallItemType = 'image';
} elseif ($typeCounts['doc'] > 0 && $typeCounts['pdf'] === 0 && $typeCounts['image'] === 0) {
    $overallItemType = 'doc';
} else {
    $overallItemType = $primaryFile['itemType'];
}

// Decide Title
if (!empty($customTitle)) {
    $finalTitle = $customTitle;
} else {
    $nameNoExt = pathinfo($primaryFile['fileName'], PATHINFO_FILENAME);
    $finalTitle = str_replace(['_', '-'], ' ', $nameNoExt);
}

$filesJson = json_encode($savedAttachments);

$sql = "INSERT INTO LibraryItems (
    Title, Description, ItemType, Category, FilePath, FileName, FileSize,
    FileExtension, FilesJson, Tags, UploadedByUserId, UploadedByName, CreatedAt, UpdatedAt
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, GETDATE(), GETDATE())";

$params = [
    $finalTitle,
    $description,
    $overallItemType,
    $category,
    $primaryFile['filePath'],
    $primaryFile['fileName'],
    $totalSize,
    $primaryFile['fileExtension'],
    $filesJson,
    $tags,
    $userId,
    $userName
];

$stmt = sqlsrv_query($conn, $sql, $params);

if ($stmt === false) {
    foreach ($movedFiles as $mf) {
        @unlink($mf);
    }
    http_response_code(500);
    echo json_encode([
        "status" => "error",
        "message" => "Failed to save library record.",
        "errors" => sqlsrv_errors()
    ]);
    exit;
}

http_response_code(201);
echo json_encode([
    "status" => "success",
    "message" => count($savedAttachments) . " file(s) saved in 1 unified library resource.",
    "uploadedCount" => count($savedAttachments),
    "fileCount" => count($savedAttachments)
]);
?>
