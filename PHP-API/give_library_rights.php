<?php
// PHP-API/give_library_rights.php
header("Content-Type: application/json; charset=UTF-8");
include_once 'config/db.php';

// 1. Update any existing library rows in UserPermissions
$updateSql = "UPDATE UserPermissions 
              SET CanView = 1, 
                  CanAdd = 1, 
                  CanUpdate = 1, 
                  CanDelete = 1, 
                  Operations = '{\"view\":true,\"add\":true,\"upload\":true,\"edit\":true,\"delete\":true}', 
                  UpdatedAt = GETDATE()
              WHERE ModuleKey = 'library'";
$updateStmt = sqlsrv_query($conn, $updateSql);

// 2. Insert library row for users who do not have one
$insertSql = "INSERT INTO UserPermissions (UserId, ModuleKey, CanView, CanAdd, CanUpdate, CanDelete, Operations, UpdatedAt)
              SELECT u.Id, 'library', 1, 1, 1, 1, '{\"view\":true,\"add\":true,\"upload\":true,\"edit\":true,\"delete\":true}', GETDATE()
              FROM Users u
              WHERE NOT EXISTS (
                  SELECT 1 FROM UserPermissions up 
                  WHERE up.UserId = u.Id AND up.ModuleKey = 'library'
              )";
$insertStmt = sqlsrv_query($conn, $insertSql);

echo json_encode([
    "status" => "success",
    "message" => "Library rights granted to all users successfully."
]);
