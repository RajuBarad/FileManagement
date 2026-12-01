<?php
include_once '../config/db.php';
include_once __DIR__ . '/user_helpers.php';

ensureUsersFullNameColumn($conn);

$data = json_decode(file_get_contents("php://input"));

if(isset($data->id)) {
    $id = $data->id;
    $fullName = property_exists($data, 'name') && trim((string)$data->name) !== '' ? trim((string)$data->name) : null;
    $username = property_exists($data, 'email') && trim((string)$data->email) !== '' ? trim((string)$data->email) : null;
    $role = isset($data->role) ? $data->role : null;
    $password = isset($data->password) && !empty($data->password) ? $data->password : null;
    $hasParent = property_exists($data, 'parentUserId');
    $parentUserId = ($hasParent && !empty($data->parentUserId) && $data->parentUserId !== 'null') ? (string)$data->parentUserId : null;

    if ($parentUserId !== null && $parentUserId === (string)$id) {
        $parentUserId = null;
    }

    // Build Error Checking
    if (!$fullName && !$username && !$role && !$password && !$hasParent) {
        http_response_code(400);
        echo json_encode(array("message" => "No data to update."));
        exit;
    }

    // Check duplicate Username if updating Email / Username
    if ($username !== null) {
        $dupSql = "SELECT Id FROM Users WHERE Username = ? AND Id != ?";
        $dupStmt = sqlsrv_query($conn, $dupSql, array($username, $id));
        if ($dupStmt && sqlsrv_has_rows($dupStmt)) {
            http_response_code(400);
            echo json_encode(array("message" => "Email / Username already exists."));
            exit;
        }
    }

    // Build Dynamic Update Query
    $sql = "UPDATE Users SET ";
    $params = array();
    $updates = array();

    if ($fullName !== null) {
        $updates[] = "FullName = ?";
        $params[] = $fullName;
    }
    if ($username !== null) {
        $updates[] = "Username = ?";
        $params[] = $username;
    }
    if ($role) {
        $updates[] = "Role = ?";
        $params[] = $role;
    }
    if ($password) {
        $updates[] = "Password = ?";
        $params[] = password_hash($password, PASSWORD_BCRYPT);
        $updates[] = "AuthToken = NULL";
    }
    if ($hasParent) {
        $updates[] = "ParentUserId = ?";
        $params[] = $parentUserId;
    }

    $sql .= implode(", ", $updates);
    $sql .= " WHERE Id = ?";
    $params[] = $id;

    $stmt = sqlsrv_query($conn, $sql, $params);

    if($stmt) {
        http_response_code(200);
        echo json_encode(array("message" => "User updated successfully."));
    } else {
        http_response_code(500);
        die(json_encode(array("error" => sqlsrv_errors())));
    }
} else {
    http_response_code(400);
    echo json_encode(array("message" => "Missing User ID."));
}
?>
