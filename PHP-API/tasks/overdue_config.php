<?php
include_once '../config/db.php';
include_once '../services/ActivityLogger.php';

function ensureOverdueSettingsSchema($conn) {
    $queries = array(
        "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[AppSettings]') AND type in (N'U'))
        BEGIN
            CREATE TABLE AppSettings (
                Id INT IDENTITY(1,1) PRIMARY KEY,
                SettingKey NVARCHAR(100) NOT NULL UNIQUE,
                SettingValue NVARCHAR(MAX) NOT NULL,
                UpdatedAt DATETIME DEFAULT GETDATE()
            );
        END",
        "IF NOT EXISTS (SELECT 1 FROM AppSettings WHERE SettingKey = 'task_overdue_alert_days')
        BEGIN
            INSERT INTO AppSettings (SettingKey, SettingValue, UpdatedAt) VALUES ('task_overdue_alert_days', '7', GETDATE());
        END"
    );

    foreach ($queries as $sql) {
        @sqlsrv_query($conn, $sql);
    }
}

function fetchOverdueAlertDays($conn) {
    $stmt = @sqlsrv_query($conn, "SELECT SettingValue FROM AppSettings WHERE SettingKey = 'task_overdue_alert_days'");
    if ($stmt !== false && $row = sqlsrv_fetch_array($stmt, SQLSRV_FETCH_ASSOC)) {
        $val = intval($row['SettingValue']);
        if ($val >= 0 && $val <= 365) {
            return $val;
        }
    }
    return 7;
}

ensureOverdueSettingsSchema($conn);

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    echo json_encode(array(
        "status" => "success",
        "overdueAlertDays" => fetchOverdueAlertDays($conn)
    ));
    exit;
}

if ($method === 'POST') {
    $data = json_decode(file_get_contents("php://input"), true);
    $requesterId = isset($_SERVER['HTTP_X_USER_ID'])
        ? intval($_SERVER['HTTP_X_USER_ID'])
        : (isset($data['userId']) ? intval($data['userId']) : 0);

    if ($requesterId <= 0) {
        http_response_code(401);
        echo json_encode(array("message" => "Unauthorized."));
        exit;
    }

    $authStmt = sqlsrv_query($conn, "SELECT Role FROM Users WHERE Id = ?", array($requesterId));
    $authRow = $authStmt ? sqlsrv_fetch_array($authStmt, SQLSRV_FETCH_ASSOC) : null;
    if (!$authRow || strtolower(trim((string)$authRow['Role'])) !== 'admin') {
        http_response_code(403);
        echo json_encode(array("message" => "Access denied. Only administrators can update this setting."));
        exit;
    }

    if (!isset($data['overdueAlertDays']) || !is_numeric($data['overdueAlertDays'])) {
        http_response_code(400);
        echo json_encode(array("message" => "Valid overdueAlertDays number is required."));
        exit;
    }

    $days = intval($data['overdueAlertDays']);
    if ($days < 0 || $days > 365) {
        http_response_code(400);
        echo json_encode(array("message" => "overdueAlertDays must be between 0 and 365."));
        exit;
    }

    $strDays = (string)$days;
    $upsertSql = "IF EXISTS (SELECT 1 FROM AppSettings WHERE SettingKey = 'task_overdue_alert_days')
                  BEGIN
                      UPDATE AppSettings SET SettingValue = ?, UpdatedAt = GETDATE() WHERE SettingKey = 'task_overdue_alert_days'
                  END
                  ELSE
                  BEGIN
                      INSERT INTO AppSettings (SettingKey, SettingValue, UpdatedAt) VALUES ('task_overdue_alert_days', ?, GETDATE())
                  END";

    $stmt = sqlsrv_query($conn, $upsertSql, array($strDays, $strDays));
    if ($stmt === false) {
        http_response_code(500);
        echo json_encode(array("error" => sqlsrv_errors()));
        exit;
    }

    logUserActivity($conn, $requesterId, 'Tasks', 'Update Overdue Config', 'Overdue Alert Days', null, "Set task overdue alert threshold to $days day(s)");

    echo json_encode(array(
        "status" => "success",
        "overdueAlertDays" => $days,
        "message" => "Overdue alert threshold saved ($days day" . ($days === 1 ? "" : "s") . ")."
    ));
    exit;
}

http_response_code(405);
echo json_encode(array("message" => "Method not allowed."));
?>
