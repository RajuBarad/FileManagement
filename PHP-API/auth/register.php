<?php
include_once '../config/db.php';
include_once __DIR__ . '/user_helpers.php';

ensureUsersFullNameColumn($conn);

$data = json_decode(file_get_contents("php://input"));

$fullName = isset($data->name) ? trim((string)$data->name) : '';
$username = isset($data->email) ? trim((string)$data->email) : '';
if ($username === '' && $fullName !== '') {
    $username = $fullName;
}
if ($fullName === '' && $username !== '') {
    $fullName = $username;
}

if($username !== '' && $fullName !== '' && isset($data->password) && !empty($data->password) && isset($data->role)) {
    $password = password_hash($data->password, PASSWORD_BCRYPT);
    $role = $data->role;
    $parentUserId = isset($data->parentUserId) && !empty($data->parentUserId) && $data->parentUserId !== 'null' ? (string)$data->parentUserId : null;

    // Check if login username/email already exists
    $checkSql = "SELECT Id FROM Users WHERE Username = ?";
    $checkStmt = sqlsrv_query($conn, $checkSql, array($username));
    if(sqlsrv_has_rows($checkStmt)) {
        http_response_code(400);
        echo json_encode(array("message" => "User with this Email / Username already exists."));
        exit;
    }

    $sql = "INSERT INTO Users (Username, FullName, Password, Role, ParentUserId) VALUES (?, ?, ?, ?, ?)";
    $params = array($username, $fullName, $password, $role, $parentUserId);
    $stmt = sqlsrv_query($conn, $sql, $params);

    if($stmt) {
        // Log activity
        include_once '../services/ActivityLogger.php';
        logUserActivity($conn, null, 'Users', 'Create User', $fullName, null, "Created new user '$fullName' ($username) with role '$role'");

        http_response_code(201);
        echo json_encode(array("message" => "User created successfully."));
    } else {
        http_response_code(500);
        die(json_encode(array("error" => sqlsrv_errors())));
    }
} else {
    http_response_code(400);
    echo json_encode(array("message" => "Incomplete data."));
}
?>
