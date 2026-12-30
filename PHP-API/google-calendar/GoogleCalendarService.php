<?php
// PHP-API/google-calendar/GoogleCalendarService.php

/**
 * Pure helper: formats a task DueDate into Google Calendar all-day start/end dates.
 * Google Calendar all-day end.date is exclusive, so end = start + 1 day.
 */
function gcalFormatAllDayEventDates($dueDateValue) {
    if ($dueDateValue === null || $dueDateValue === '') {
        return null;
    }

    try {
        if ($dueDateValue instanceof DateTimeInterface) {
            $start = new DateTimeImmutable($dueDateValue->format('Y-m-d'));
        } else {
            $raw = trim((string)$dueDateValue);
            if ($raw === '') {
                return null;
            }
            $datePart = substr($raw, 0, 10);
            $dt = DateTimeImmutable::createFromFormat('Y-m-d', $datePart);
            if ($dt === false || $dt->format('Y-m-d') !== $datePart) {
                $dt = new DateTimeImmutable($raw);
            }
            $start = new DateTimeImmutable($dt->format('Y-m-d'));
        }
        $end = $start->modify('+1 day');
        return array(
            'startDate' => $start->format('Y-m-d'),
            'endDate' => $end->format('Y-m-d')
        );
    } catch (Throwable $e) {
        return null;
    }
}

/**
 * Pure helper: extracts YYYY-MM-DD from a Google Calendar event start object.
 */
function gcalExtractDueDateFromEvent(array $event) {
    if (isset($event['start']['date']) && trim((string)$event['start']['date']) !== '') {
        return substr(trim((string)$event['start']['date']), 0, 10);
    }
    if (isset($event['start']['dateTime']) && trim((string)$event['start']['dateTime']) !== '') {
        try {
            $dt = new DateTimeImmutable((string)$event['start']['dateTime']);
            return $dt->format('Y-m-d');
        } catch (Throwable $e) {
            return substr(trim((string)$event['start']['dateTime']), 0, 10);
        }
    }
    return null;
}

/**
 * Pure helper: maps task priority to Google Calendar colorId.
 */
function gcalPriorityToColorId($priority) {
    $p = strtolower(trim((string)$priority));
    if ($p === 'high') return '11';   // Tomato
    if ($p === 'medium') return '5';  // Banana
    if ($p === 'low') return '2';     // Sage
    return '9';                       // Blueberry
}

/**
 * Pure helper: computes canonical hash for 2-way loop prevention.
 */
function gcalComputeSyncHash($title, $description, $dueDate, $priority = 'Medium') {
    $dates = gcalFormatAllDayEventDates($dueDate);
    $normalized = array(
        'title' => trim((string)$title),
        'description' => trim(str_replace("\r\n", "\n", (string)$description)),
        'dueDate' => $dates ? $dates['startDate'] : '',
        'priority' => ucfirst(strtolower(trim((string)$priority))) ?: 'Medium'
    );
    return hash('sha256', json_encode($normalized, JSON_UNESCAPED_UNICODE));
}

/**
 * Pure helper: checks whether a task status represents a completed state.
 */
function gcalIsCompletedStatusValue($status, array $completedSectionIds = array()) {
    $norm = strtolower(trim((string)$status));
    if ($norm === 'done' || $norm === 'completed') {
        return true;
    }
    foreach ($completedSectionIds as $secId) {
        if (strtolower(trim((string)$secId)) === $norm) {
            return true;
        }
    }
    return false;
}

/**
 * Pure helper: builds Google Calendar Event JSON payload from a task array.
 */
function gcalBuildEventPayload(array $task) {
    $dates = gcalFormatAllDayEventDates($task['DueDate'] ?? null);
    if (!$dates) {
        return null;
    }

    return array(
        'summary' => trim((string)($task['Title'] ?? 'Untitled Task')),
        'description' => (string)($task['Description'] ?? ''),
        'start' => array('date' => $dates['startDate']),
        'end' => array('date' => $dates['endDate']),
        'colorId' => gcalPriorityToColorId($task['Priority'] ?? 'Medium'),
        'reminders' => array(
            'useDefault' => true
        ),
        'extendedProperties' => array(
            'private' => array(
                'appSource' => 'bva-drive',
                'appTaskId' => (string)$task['Id'],
                'appPriority' => (string)($task['Priority'] ?? 'Medium')
            )
        )
    );
}

/**
 * Ensures required SQL Server tables and columns exist idempotently.
 */
function gcalEnsureSchema($conn) {
    static $ensured = false;
    if ($ensured || !$conn) {
        return;
    }

    $taskIdColType = 'UNIQUEIDENTIFIER';
    $typeStmt = @sqlsrv_query($conn, "SELECT TOP 1 UPPER(DATA_TYPE) as DataType FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'Tasks' AND COLUMN_NAME = 'Id'");
    if ($typeStmt !== false && $typeRow = sqlsrv_fetch_array($typeStmt, SQLSRV_FETCH_ASSOC)) {
        if (($typeRow['DataType'] ?? '') !== 'UNIQUEIDENTIFIER') {
            $taskIdColType = 'INT';
        }
    }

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
        "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Tasks]') AND name = 'UpdatedAt')
        BEGIN
            ALTER TABLE Tasks ADD UpdatedAt DATETIME NULL;
        END",
        "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Tasks]') AND name = 'CompletedAt')
        BEGIN
            ALTER TABLE Tasks ADD CompletedAt DATETIME NULL;
        END",
        "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[GoogleCalendarConnections]') AND type in (N'U'))
        BEGIN
            CREATE TABLE GoogleCalendarConnections (
                Id INT IDENTITY(1,1) PRIMARY KEY,
                UserId INT NOT NULL UNIQUE,
                GoogleEmail NVARCHAR(255) NULL,
                CalendarId NVARCHAR(255) NOT NULL DEFAULT 'primary',
                CalendarName NVARCHAR(255) NULL,
                CalendarMode NVARCHAR(30) NOT NULL DEFAULT 'primary',
                SyncScope NVARCHAR(30) NOT NULL DEFAULT 'all',
                AccessToken NVARCHAR(MAX) NULL,
                RefreshToken NVARCHAR(MAX) NULL,
                TokenExpiresAt DATETIME2 NULL,
                SyncToken NVARCHAR(500) NULL,
                SyncEnabled BIT NOT NULL DEFAULT 1,
                LastSyncedAt DATETIME2 NULL,
                LastError NVARCHAR(500) NULL,
                CreatedAt DATETIME2 DEFAULT GETDATE(),
                UpdatedAt DATETIME2 DEFAULT GETDATE(),
                FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE
            );
        END",
        "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[TaskCalendarEvents]') AND type in (N'U'))
        BEGIN
            CREATE TABLE TaskCalendarEvents (
                Id INT IDENTITY(1,1) PRIMARY KEY,
                TaskId {$taskIdColType} NOT NULL,
                UserId INT NOT NULL,
                CalendarId NVARCHAR(255) NOT NULL DEFAULT 'primary',
                GoogleEventId NVARCHAR(255) NOT NULL,
                GoogleEtag NVARCHAR(255) NULL,
                HtmlLink NVARCHAR(500) NULL,
                LastSyncedHash NVARCHAR(64) NULL,
                SyncStatus NVARCHAR(30) NOT NULL DEFAULT 'synced',
                LastError NVARCHAR(500) NULL,
                LastPushedAt DATETIME2 NULL,
                LastPulledAt DATETIME2 NULL,
                FOREIGN KEY (TaskId) REFERENCES Tasks(Id) ON DELETE CASCADE,
                FOREIGN KEY (UserId) REFERENCES Users(Id),
                CONSTRAINT UQ_TaskCalendar_Task_User UNIQUE (TaskId, UserId)
            );
            CREATE INDEX IX_TaskCalendarEvents_UserEvent ON TaskCalendarEvents (UserId, GoogleEventId);
        END",
        "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[GoogleOAuthStates]') AND type in (N'U'))
        BEGIN
            CREATE TABLE GoogleOAuthStates (
                StateToken VARCHAR(128) PRIMARY KEY,
                UserId INT NOT NULL,
                OriginUrl NVARCHAR(500) NULL,
                ExpiresAt DATETIME2 NOT NULL,
                CreatedAt DATETIME2 DEFAULT GETDATE(),
                FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE
            );
        END"
    );

    foreach ($queries as $sql) {
        $qStmt = sqlsrv_query($conn, $sql);
        if ($qStmt === false) {
            error_log('gcalEnsureSchema query error: ' . json_encode(sqlsrv_errors()));
        }
    }

    $ensured = true;
}

function gcalGetSetting($conn, $key, $default = '') {
    $stmt = @sqlsrv_query($conn, "SELECT SettingValue FROM AppSettings WHERE SettingKey = ?", array($key));
    if ($stmt !== false && $row = sqlsrv_fetch_array($stmt, SQLSRV_FETCH_ASSOC)) {
        return (string)$row['SettingValue'];
    }
    return $default;
}

function gcalSetSetting($conn, $key, $value) {
    $sql = "IF EXISTS (SELECT 1 FROM AppSettings WHERE SettingKey = ?)
            BEGIN
                UPDATE AppSettings SET SettingValue = ?, UpdatedAt = GETDATE() WHERE SettingKey = ?
            END
            ELSE
            BEGIN
                INSERT INTO AppSettings (SettingKey, SettingValue, UpdatedAt) VALUES (?, ?, GETDATE())
            END";
    $val = (string)$value;
    $stmt = sqlsrv_query($conn, $sql, array($key, $val, $key, $key, $val));
    return $stmt !== false;
}

function gcalDefaultRedirectUri() {
    $base = defined('API_BASE_URL') ? rtrim(API_BASE_URL, '/') : 'http://localhost:888';
    return $base . '/google-calendar/oauth_callback.php';
}

function gcalGetOAuthConfig($conn) {
    gcalEnsureSchema($conn);
    $clientId = trim(gcalGetSetting($conn, 'google_oauth_client_id', ''));
    $clientSecret = trim(gcalGetSetting($conn, 'google_oauth_client_secret', ''));
    $customRedirect = trim(gcalGetSetting($conn, 'google_oauth_redirect_uri', ''));
    $enabledRaw = trim(gcalGetSetting($conn, 'google_calendar_enabled', '1'));
    $enabled = ($enabledRaw !== '0' && strtolower($enabledRaw) !== 'false');
    $redirectUri = $customRedirect !== '' ? $customRedirect : gcalDefaultRedirectUri();

    return array(
        'enabled' => $enabled,
        'clientId' => $clientId,
        'clientSecret' => $clientSecret,
        'redirectUri' => $redirectUri,
        'defaultRedirectUri' => gcalDefaultRedirectUri(),
        'configured' => ($clientId !== '' && $clientSecret !== '')
    );
}

function gcalGetRequestHeadersNormalized() {
    $headers = array();
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            $headers[strtolower($k)] = $v;
        }
    }
    foreach ($_SERVER as $k => $v) {
        if (strpos($k, 'HTTP_') === 0) {
            $name = strtolower(str_replace('_', '-', substr($k, 5)));
            if (!isset($headers[$name])) {
                $headers[$name] = $v;
            }
        }
    }
    return $headers;
}

function gcalRequireAuthUser($conn, $bodyData = null) {
    $headers = gcalGetRequestHeadersNormalized();
    $token = null;
    $userId = null;

    if (isset($headers['authorization']) && preg_match('/Bearer\s+(\S+)/i', $headers['authorization'], $m)) {
        $token = $m[1];
    } elseif (isset($headers['x-auth-token'])) {
        $token = $headers['x-auth-token'];
    }

    if (isset($headers['x-user-id'])) {
        $userId = $headers['x-user-id'];
    }

    if (is_array($bodyData)) {
        if (!$userId && isset($bodyData['userId'])) $userId = $bodyData['userId'];
        if (!$token && isset($bodyData['token'])) $token = $bodyData['token'];
    }

    if (!$userId && isset($_GET['userId'])) $userId = $_GET['userId'];
    if (!$token && isset($_GET['token'])) $token = $_GET['token'];

    if (!$userId || !$token) {
        http_response_code(401);
        echo json_encode(array('message' => 'Authentication required.'));
        exit;
    }

    include_once __DIR__ . '/../auth/user_helpers.php';
    ensureUsersFullNameColumn($conn);
    $displaySql = userDisplayNameSql();

    $sql = "SELECT Id, Username, {$displaySql} as DisplayName, Role, AuthToken FROM Users WHERE Id = ?";
    $stmt = sqlsrv_query($conn, $sql, array(intval($userId)));
    $row = $stmt ? sqlsrv_fetch_array($stmt, SQLSRV_FETCH_ASSOC) : null;

    if (!$row || empty($row['AuthToken']) || !hash_equals((string)$row['AuthToken'], (string)$token)) {
        http_response_code(401);
        echo json_encode(array('message' => 'Invalid or expired session token.'));
        exit;
    }

    return array(
        'id' => intval($row['Id']),
        'name' => (string)$row['DisplayName'],
        'email' => (string)$row['Username'],
        'role' => strtolower(trim((string)$row['Role']))
    );
}

function gcalRequireAdminUser($conn, $bodyData = null) {
    $user = gcalRequireAuthUser($conn, $bodyData);
    if ($user['role'] !== 'admin') {
        http_response_code(403);
        echo json_encode(array('message' => 'Access denied. Admin privileges required.'));
        exit;
    }
    return $user;
}

function gcalResolveCaInfo() {
    $candidates = array(
        __DIR__ . '/../notifications/cacert.pem',
        ini_get('curl.cainfo'),
        ini_get('openssl.cafile')
    );
    foreach ($candidates as $path) {
        if (is_string($path) && trim($path) !== '' && file_exists(trim($path))) {
            return trim($path);
        }
    }
    return null;
}

function gcalHttpRequest($method, $url, array $headers = array(), $body = null, $timeout = 8) {
    if (!function_exists('curl_init')) {
        return array('status' => 0, 'body' => '', 'json' => null, 'error' => 'PHP curl extension is not enabled.');
    }

    $ch = curl_init($url);
    $opts = array(
        CURLOPT_CUSTOMREQUEST => strtoupper($method),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2
    );

    if ($body !== null) {
        $opts[CURLOPT_POSTFIELDS] = $body;
    }

    if (!empty($headers)) {
        $opts[CURLOPT_HTTPHEADER] = $headers;
    }

    $caInfo = gcalResolveCaInfo();
    if ($caInfo !== null) {
        $opts[CURLOPT_CAINFO] = $caInfo;
    }

    curl_setopt_array($ch, $opts);
    $respBody = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr = curl_error($ch);
    curl_close($ch);

    if ($respBody === false) {
        return array('status' => 0, 'body' => '', 'json' => null, 'error' => $curlErr ?: 'HTTP request failed');
    }

    $decoded = json_decode($respBody, true);
    return array(
        'status' => $httpCode,
        'body' => $respBody,
        'json' => is_array($decoded) ? $decoded : null,
        'error' => ($httpCode >= 200 && $httpCode < 300) ? null : ($decoded['error_description'] ?? $decoded['error']['message'] ?? "HTTP $httpCode")
    );
}

function gcalGetConnection($conn, $userId) {
    gcalEnsureSchema($conn);
    $sql = "SELECT * FROM GoogleCalendarConnections WHERE UserId = ?";
    $stmt = sqlsrv_query($conn, $sql, array(intval($userId)));
    if ($stmt === false) {
        return null;
    }
    $row = sqlsrv_fetch_array($stmt, SQLSRV_FETCH_ASSOC);
    return $row ?: null;
}

function gcalGetValidAccessToken($conn, array $connectionRow) {
    $accessToken = (string)($connectionRow['AccessToken'] ?? '');
    $refreshToken = (string)($connectionRow['RefreshToken'] ?? '');
    $expiresAt = $connectionRow['TokenExpiresAt'] ?? null;

    $isValid = false;
    if ($accessToken !== '' && $expiresAt instanceof DateTimeInterface) {
        $nowPlusBuffer = new DateTimeImmutable('+60 seconds');
        if ($expiresAt > $nowPlusBuffer) {
            $isValid = true;
        }
    }

    if ($isValid) {
        return $accessToken;
    }

    if ($refreshToken === '') {
        return null;
    }

    $oauth = gcalGetOAuthConfig($conn);
    if (!$oauth['configured']) {
        return null;
    }

    $postFields = http_build_query(array(
        'client_id' => $oauth['clientId'],
        'client_secret' => $oauth['clientSecret'],
        'refresh_token' => $refreshToken,
        'grant_type' => 'refresh_token'
    ));

    $res = gcalHttpRequest(
        'POST',
        'https://oauth2.googleapis.com/token',
        array('Content-Type: application/x-www-form-urlencoded'),
        $postFields,
        10
    );

    if ($res['status'] === 200 && !empty($res['json']['access_token'])) {
        $newAccessToken = (string)$res['json']['access_token'];
        $expiresIn = max(60, intval($res['json']['expires_in'] ?? 3600));
        $newExpiresAt = (new DateTimeImmutable('+' . $expiresIn . ' seconds'))->format('Y-m-d H:i:s');

        sqlsrv_query(
            $conn,
            "UPDATE GoogleCalendarConnections SET AccessToken = ?, TokenExpiresAt = ?, LastError = NULL, UpdatedAt = GETDATE() WHERE UserId = ?",
            array($newAccessToken, $newExpiresAt, intval($connectionRow['UserId']))
        );

        return $newAccessToken;
    }

    $errMsg = $res['error'] ?: 'Token refresh failed';
    if (isset($res['json']['error']) && $res['json']['error'] === 'invalid_grant') {
        sqlsrv_query(
            $conn,
            "UPDATE GoogleCalendarConnections SET SyncEnabled = 0, LastError = ?, UpdatedAt = GETDATE() WHERE UserId = ?",
            array('Google access revoked or expired. Please reconnect.', intval($connectionRow['UserId']))
        );
    } else {
        sqlsrv_query(
            $conn,
            "UPDATE GoogleCalendarConnections SET LastError = ?, UpdatedAt = GETDATE() WHERE UserId = ?",
            array(substr($errMsg, 0, 490), intval($connectionRow['UserId']))
        );
    }

    return null;
}

function gcalEnsureDedicatedCalendar($conn, $userId, $accessToken) {
    $listRes = gcalHttpRequest(
        'GET',
        'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=writer',
        array('Authorization: Bearer ' . $accessToken),
        null,
        8
    );

    if ($listRes['status'] === 200 && !empty($listRes['json']['items'])) {
        foreach ($listRes['json']['items'] as $cal) {
            if (isset($cal['summary']) && strcasecmp(trim($cal['summary']), 'BVA Tasks') === 0) {
                return array(
                    'id' => (string)$cal['id'],
                    'name' => (string)$cal['summary']
                );
            }
        }
    }

    $createRes = gcalHttpRequest(
        'POST',
        'https://www.googleapis.com/calendar/v3/calendars',
        array(
            'Authorization: Bearer ' . $accessToken,
            'Content-Type: application/json'
        ),
        json_encode(array(
            'summary' => 'BVA Tasks',
            'description' => 'Tasks synchronized from BVA Drive Task Board'
        )),
        8
    );

    if ($createRes['status'] >= 200 && $createRes['status'] < 300 && !empty($createRes['json']['id'])) {
        return array(
            'id' => (string)$createRes['json']['id'],
            'name' => (string)($createRes['json']['summary'] ?? 'BVA Tasks')
        );
    }

    return null;
}

function gcalGetCompletedSectionIds($conn) {
    $ids = array('Done', 'Completed');
    $stmt = @sqlsrv_query($conn, "SELECT Id FROM BoardSections WHERE IsCompletedSection = 1");
    if ($stmt !== false) {
        while ($row = sqlsrv_fetch_array($stmt, SQLSRV_FETCH_ASSOC)) {
            $ids[] = (string)$row['Id'];
        }
    }
    return array_values(array_unique($ids));
}

function gcalDeleteGoogleEventApi($accessToken, $calendarId, $eventId) {
    if (!$accessToken || !$calendarId || !$eventId) {
        return false;
    }
    $url = 'https://www.googleapis.com/calendar/v3/calendars/' . rawurlencode($calendarId) . '/events/' . rawurlencode($eventId);
    $res = gcalHttpRequest('DELETE', $url, array('Authorization: Bearer ' . $accessToken), null, 6);
    // 204/200 deleted, 404/410 already deleted
    return ($res['status'] >= 200 && $res['status'] < 300) || $res['status'] === 404 || $res['status'] === 410;
}

/**
 * Outbound Push: Synchronizes a single task across all relevant connected users' Google Calendars.
 * Never throws; catches errors cleanly so task mutations are never blocked.
 */
function gcalSyncTask($conn, $taskId) {
    try {
        gcalEnsureSchema($conn);
        $oauth = gcalGetOAuthConfig($conn);
        if (!$oauth['enabled']) {
            return;
        }
        $tid = trim((string)$taskId);
        if ($tid === '') {
            return;
        }

        $taskStmt = sqlsrv_query(
            $conn,
            "SELECT CAST(Id AS NVARCHAR(36)) as Id, Title, Description, Status, Priority, DueDate, CreatedByUserId, AssignedToUserId, CAST(ParentTaskId AS NVARCHAR(36)) as ParentTaskId, UpdatedAt FROM Tasks WHERE Id = ?",
            array($tid)
        );
        $task = $taskStmt ? sqlsrv_fetch_array($taskStmt, SQLSRV_FETCH_ASSOC) : null;
        if (!$task) {
            return;
        }

        // Gather assignees
        $assigneeIds = array();
        if (!empty($task['AssignedToUserId'])) {
            $assigneeIds[] = intval($task['AssignedToUserId']);
        }
        $aStmt = sqlsrv_query($conn, "SELECT UserId FROM TaskAssignments WHERE TaskId = ?", array($tid));
        if ($aStmt) {
            while ($aRow = sqlsrv_fetch_array($aStmt, SQLSRV_FETCH_ASSOC)) {
                $assigneeIds[] = intval($aRow['UserId']);
            }
        }
        $assigneeIds = array_values(array_unique(array_filter($assigneeIds)));
        $creatorId = intval($task['CreatedByUserId']);

        // Existing mappings for this task
        $existingMappings = array();
        $mStmt = sqlsrv_query($conn, "SELECT * FROM TaskCalendarEvents WHERE TaskId = ?", array($tid));
        if ($mStmt) {
            while ($mRow = sqlsrv_fetch_array($mStmt, SQLSRV_FETCH_ASSOC)) {
                $existingMappings[intval($mRow['UserId'])] = $mRow;
            }
        }

        $completedIds = gcalGetCompletedSectionIds($conn);
        $isCompleted = gcalIsCompletedStatusValue($task['Status'] ?? '', $completedIds);
        $dates = gcalFormatAllDayEventDates($task['DueDate'] ?? null);
        $shouldExistInCalendar = (!$isCompleted && $dates !== null);

        // Candidate users = creator + assignees
        $candidateIds = array_values(array_unique(array_merge(array($creatorId), $assigneeIds)));
        if (empty($candidateIds) && empty($existingMappings)) {
            return;
        }

        // Load connections for candidate + mapped users
        $allLookupIds = array_values(array_unique(array_merge($candidateIds, array_keys($existingMappings))));
        $placeholders = implode(',', array_fill(0, count($allLookupIds), '?'));
        $connectionsByUser = array();
        $cStmt = sqlsrv_query($conn, "SELECT * FROM GoogleCalendarConnections WHERE UserId IN ($placeholders)", $allLookupIds);
        if ($cStmt) {
            while ($cRow = sqlsrv_fetch_array($cStmt, SQLSRV_FETCH_ASSOC)) {
                $connectionsByUser[intval($cRow['UserId'])] = $cRow;
            }
        }

        // Determine which users are eligible
        $eligibleUserIds = array();
        if ($shouldExistInCalendar) {
            foreach ($candidateIds as $uid) {
                if (!isset($connectionsByUser[$uid])) continue;
                $c = $connectionsByUser[$uid];
                if (empty($c['SyncEnabled']) || empty($c['RefreshToken'])) continue;

                $scope = strtolower(trim((string)($c['SyncScope'] ?? 'all')));
                $isAssignee = in_array($uid, $assigneeIds, true);
                $isCreator = ($uid === $creatorId);
                if ($scope === 'assigned' && !$isAssignee) {
                    continue;
                }
                if ($isAssignee || $isCreator) {
                    $eligibleUserIds[] = $uid;
                }
            }
        }

        // 1. Delete events for users who have an existing mapping but are no longer eligible
        foreach ($existingMappings as $uid => $mapping) {
            if (!in_array($uid, $eligibleUserIds, true)) {
                if (isset($connectionsByUser[$uid])) {
                    $token = gcalGetValidAccessToken($conn, $connectionsByUser[$uid]);
                    if ($token) {
                        gcalDeleteGoogleEventApi($token, $mapping['CalendarId'], $mapping['GoogleEventId']);
                    }
                }
                sqlsrv_query($conn, "DELETE FROM TaskCalendarEvents WHERE Id = ?", array($mapping['Id']));
            }
        }

        if (!$shouldExistInCalendar || empty($eligibleUserIds)) {
            return;
        }

        // 2. Create or update events for eligible connected users
        $payload = gcalBuildEventPayload($task);
        if (!$payload) {
            return;
        }
        $targetHash = gcalComputeSyncHash(
            $task['Title'] ?? '',
            $task['Description'] ?? '',
            $task['DueDate'] ?? null,
            $task['Priority'] ?? 'Medium'
        );

        foreach ($eligibleUserIds as $uid) {
            $connRow = $connectionsByUser[$uid];
            $targetCalId = (string)($connRow['CalendarId'] ?: 'primary');
            $mapping = $existingMappings[$uid] ?? null;

            if ($mapping && $mapping['LastSyncedHash'] === $targetHash && $mapping['SyncStatus'] === 'synced' && $mapping['CalendarId'] === $targetCalId) {
                continue;
            }

            $token = gcalGetValidAccessToken($conn, $connRow);
            if (!$token) {
                if ($mapping) {
                    sqlsrv_query(
                        $conn,
                        "UPDATE TaskCalendarEvents SET SyncStatus = 'error', LastError = ? WHERE Id = ?",
                        array('OAuth token unavailable', $mapping['Id'])
                    );
                }
                continue;
            }

            // If user switched calendarId, remove old event first
            if ($mapping && $mapping['CalendarId'] !== $targetCalId) {
                gcalDeleteGoogleEventApi($token, $mapping['CalendarId'], $mapping['GoogleEventId']);
                sqlsrv_query($conn, "DELETE FROM TaskCalendarEvents WHERE Id = ?", array($mapping['Id']));
                $mapping = null;
            }

            $headers = array(
                'Authorization: Bearer ' . $token,
                'Content-Type: application/json'
            );
            $jsonBody = json_encode($payload, JSON_UNESCAPED_UNICODE);
            $res = null;

            if ($mapping) {
                $patchUrl = 'https://www.googleapis.com/calendar/v3/calendars/' . rawurlencode($targetCalId) . '/events/' . rawurlencode($mapping['GoogleEventId']);
                $res = gcalHttpRequest('PATCH', $patchUrl, $headers, $jsonBody, 6);
                if ($res['status'] === 404 || $res['status'] === 410) {
                    // Event was deleted externally; re-create
                    $mapping = null;
                }
            }

            if (!$mapping) {
                $insertUrl = 'https://www.googleapis.com/calendar/v3/calendars/' . rawurlencode($targetCalId) . '/events';
                $res = gcalHttpRequest('POST', $insertUrl, $headers, $jsonBody, 6);
            }

            if ($res && $res['status'] >= 200 && $res['status'] < 300 && !empty($res['json']['id'])) {
                $eventId = (string)$res['json']['id'];
                $etag = (string)($res['json']['etag'] ?? '');
                $htmlLink = (string)($res['json']['htmlLink'] ?? '');

                $upsertSql = "IF EXISTS (SELECT 1 FROM TaskCalendarEvents WHERE TaskId = ? AND UserId = ?)
                              BEGIN
                                  UPDATE TaskCalendarEvents
                                  SET CalendarId = ?, GoogleEventId = ?, GoogleEtag = ?, HtmlLink = ?, LastSyncedHash = ?, SyncStatus = 'synced', LastError = NULL, LastPushedAt = GETDATE()
                                  WHERE TaskId = ? AND UserId = ?
                              END
                              ELSE
                              BEGIN
                                  INSERT INTO TaskCalendarEvents (TaskId, UserId, CalendarId, GoogleEventId, GoogleEtag, HtmlLink, LastSyncedHash, SyncStatus, LastPushedAt)
                                  VALUES (?, ?, ?, ?, ?, ?, ?, 'synced', GETDATE())
                              END";
                sqlsrv_query($conn, $upsertSql, array(
                    $tid, $uid,
                    $targetCalId, $eventId, $etag, $htmlLink, $targetHash, $tid, $uid,
                    $tid, $uid, $targetCalId, $eventId, $etag, $htmlLink, $targetHash
                ));
            } else {
                $err = substr((string)($res['error'] ?? 'Google Calendar API error'), 0, 490);
                if ($mapping) {
                    sqlsrv_query(
                        $conn,
                        "UPDATE TaskCalendarEvents SET SyncStatus = 'error', LastError = ? WHERE Id = ?",
                        array($err, $mapping['Id'])
                    );
                }
            }
        }
    } catch (Throwable $e) {
        error_log('gcalSyncTask failed: ' . $e->getMessage());
    }
}

/**
 * Outbound Delete: Must be called BEFORE deleting row from Tasks table.
 */
function gcalDeleteTaskEvents($conn, $taskId) {
    try {
        gcalEnsureSchema($conn);
        $oauth = gcalGetOAuthConfig($conn);
        if (!$oauth['enabled']) {
            return;
        }
        $tid = trim((string)$taskId);
        if ($tid === '') {
            return;
        }

        $sql = "SELECT tce.Id, tce.UserId, tce.CalendarId, tce.GoogleEventId
                FROM TaskCalendarEvents tce
                WHERE tce.TaskId = ?";
        $stmt = sqlsrv_query($conn, $sql, array($tid));
        if ($stmt === false) {
            return;
        }

        $rows = array();
        while ($row = sqlsrv_fetch_array($stmt, SQLSRV_FETCH_ASSOC)) {
            $rows[] = $row;
        }

        foreach ($rows as $row) {
            $connRow = gcalGetConnection($conn, intval($row['UserId']));
            if ($connRow && !empty($connRow['SyncEnabled'])) {
                $token = gcalGetValidAccessToken($conn, $connRow);
                if ($token) {
                    gcalDeleteGoogleEventApi($token, $row['CalendarId'], $row['GoogleEventId']);
                }
            }
        }
    } catch (Throwable $e) {
        error_log('gcalDeleteTaskEvents failed: ' . $e->getMessage());
    }
}

/**
 * Bidirectional Sync for a single user:
 * 1) Pulls incremental changes from Google Calendar (2-way updates, deletions, and dedicated-calendar new tasks).
 * 2) Pushes any active un-synced/errored tasks with DueDate to Google Calendar.
 */
function gcalSyncUser($conn, $userId, $pushMissingTasks = true) {
    gcalEnsureSchema($conn);
    $oauth = gcalGetOAuthConfig($conn);
    if (!$oauth['enabled']) {
        return array('error' => 'Google Calendar integration is disabled by the administrator.', 'statusCode' => 403);
    }
    $uid = intval($userId);
    $connRow = gcalGetConnection($conn, $uid);
    if (!$connRow || empty($connRow['RefreshToken'])) {
        return array('error' => 'Google Calendar is not connected for this user.', 'statusCode' => 400);
    }

    if (empty($connRow['SyncEnabled'])) {
        return array('error' => 'Google Calendar sync is paused or requires reconnection.', 'statusCode' => 400);
    }

    $accessToken = gcalGetValidAccessToken($conn, $connRow);
    if (!$accessToken) {
        return array('error' => 'Unable to refresh Google access token. Please reconnect Google Calendar.', 'statusCode' => 401);
    }

    $calendarId = (string)($connRow['CalendarId'] ?: 'primary');
    $calendarMode = strtolower(trim((string)($connRow['CalendarMode'] ?: 'primary')));
    $syncToken = trim((string)($connRow['SyncToken'] ?? ''));

    $pulled = array('created' => 0, 'updated' => 0, 'unscheduled' => 0);
    $items = array();
    $nextSyncToken = null;
    $usedSyncToken = ($syncToken !== '');

    // Fetch events from Google Calendar (handle 410 syncToken expiry)
    for ($attempt = 0; $attempt < 2; $attempt++) {
        $items = array();
        $pageToken = null;
        $needFullReset = false;

        do {
            $query = array(
                'maxResults' => 250,
                'showDeleted' => 'true',
                'singleEvents' => 'false'
            );
            if ($usedSyncToken && $syncToken !== '') {
                $query['syncToken'] = $syncToken;
            } else {
                // Full seed: limit primary calendar lookback to 90 days to stay fast
                if ($calendarMode === 'primary') {
                    $query['timeMin'] = (new DateTimeImmutable('-90 days'))->format(DateTimeInterface::RFC3339);
                }
            }
            if ($pageToken) {
                $query['pageToken'] = $pageToken;
            }

            $url = 'https://www.googleapis.com/calendar/v3/calendars/' . rawurlencode($calendarId) . '/events?' . http_build_query($query);
            $res = gcalHttpRequest('GET', $url, array('Authorization: Bearer ' . $accessToken), null, 12);

            if ($res['status'] === 410 && $usedSyncToken) {
                // Sync token expired; reset and retry without syncToken
                $syncToken = '';
                $usedSyncToken = false;
                $needFullReset = true;
                sqlsrv_query($conn, "UPDATE GoogleCalendarConnections SET SyncToken = NULL WHERE UserId = ?", array($uid));
                break;
            }

            if ($res['status'] < 200 || $res['status'] >= 300) {
                $errMsg = substr((string)($res['error'] ?: 'Failed to fetch Google Calendar events'), 0, 490);
                sqlsrv_query($conn, "UPDATE GoogleCalendarConnections SET LastError = ?, UpdatedAt = GETDATE() WHERE UserId = ?", array($errMsg, $uid));
                return array('error' => $errMsg, 'statusCode' => 502);
            }

            $json = $res['json'] ?: array();
            if (!empty($json['items']) && is_array($json['items'])) {
                foreach ($json['items'] as $it) {
                    $items[] = $it;
                }
            }
            $pageToken = $json['nextPageToken'] ?? null;
            if (!empty($json['nextSyncToken'])) {
                $nextSyncToken = (string)$json['nextSyncToken'];
            }
        } while ($pageToken);

        if (!$needFullReset) {
            break;
        }
    }

    $completedIds = gcalGetCompletedSectionIds($conn);
    $tasksToPropagate = array();

    foreach ($items as $event) {
        if (!is_array($event) || empty($event['id'])) {
            continue;
        }

        $googleEventId = (string)$event['id'];
        $eventStatus = strtolower((string)($event['status'] ?? 'confirmed'));
        $extTaskId = isset($event['extendedProperties']['private']['appTaskId'])
            ? trim((string)$event['extendedProperties']['private']['appTaskId'])
            : '';

        // Look up existing mapping for this user
        $mStmt = sqlsrv_query(
            $conn,
            "SELECT Id, CAST(TaskId AS NVARCHAR(36)) as TaskId, UserId, CalendarId, GoogleEventId, LastSyncedHash FROM TaskCalendarEvents WHERE UserId = ? AND GoogleEventId = ?",
            array($uid, $googleEventId)
        );
        $mapping = $mStmt ? sqlsrv_fetch_array($mStmt, SQLSRV_FETCH_ASSOC) : null;

        if (!$mapping && $extTaskId !== '') {
            $mStmt2 = sqlsrv_query(
                $conn,
                "SELECT Id, CAST(TaskId AS NVARCHAR(36)) as TaskId, UserId, CalendarId, GoogleEventId, LastSyncedHash FROM TaskCalendarEvents WHERE TaskId = ? AND UserId = ?",
                array($extTaskId, $uid)
            );
            $mapping = $mStmt2 ? sqlsrv_fetch_array($mStmt2, SQLSRV_FETCH_ASSOC) : null;
        }

        $matchedTaskId = $mapping ? trim((string)$mapping['TaskId']) : $extTaskId;

        if ($matchedTaskId !== '') {
            // Load task from DB
            $tStmt = sqlsrv_query(
                $conn,
                "SELECT CAST(Id AS NVARCHAR(36)) as Id, Title, Description, Status, Priority, DueDate, UpdatedAt FROM Tasks WHERE Id = ?",
                array($matchedTaskId)
            );
            $task = $tStmt ? sqlsrv_fetch_array($tStmt, SQLSRV_FETCH_ASSOC) : null;

            if (!$task) {
                if ($mapping) {
                    sqlsrv_query($conn, "DELETE FROM TaskCalendarEvents WHERE Id = ?", array($mapping['Id']));
                }
                continue;
            }

            if ($eventStatus === 'cancelled') {
                // Only unschedule if the mapping still existed and task is currently active with DueDate
                if ($mapping && $task['DueDate'] !== null && !gcalIsCompletedStatusValue($task['Status'], $completedIds)) {
                    sqlsrv_query($conn, "UPDATE Tasks SET DueDate = NULL, UpdatedAt = GETDATE() WHERE Id = ?", array($matchedTaskId));
                    sqlsrv_query($conn, "DELETE FROM TaskCalendarEvents WHERE Id = ?", array($mapping['Id']));
                    $tasksToPropagate[$matchedTaskId] = true;
                    $pulled['unscheduled']++;
                } elseif ($mapping) {
                    sqlsrv_query($conn, "DELETE FROM TaskCalendarEvents WHERE Id = ?", array($mapping['Id']));
                }
                continue;
            }

            // Active event updated in Google Calendar
            $newTitle = trim((string)($event['summary'] ?? ''));
            $newDesc = (string)($event['description'] ?? '');
            $newDueDate = gcalExtractDueDateFromEvent($event);

            if ($newTitle === '') {
                continue;
            }

            $incomingHash = gcalComputeSyncHash($newTitle, $newDesc, $newDueDate, $task['Priority'] ?? 'Medium');
            $currentDbHash = gcalComputeSyncHash($task['Title'], $task['Description'], $task['DueDate'], $task['Priority'] ?? 'Medium');

            // Skip if matches last synced hash or already identical in DB
            if (($mapping && $mapping['LastSyncedHash'] === $incomingHash) || $currentDbHash === $incomingHash) {
                continue;
            }

            // Timestamp conflict check: if DB was modified strictly after Google event updated (+5s grace), DB wins
            $googleUpdatedTs = isset($event['updated']) ? strtotime((string)$event['updated']) : 0;
            $dbUpdatedTs = ($task['UpdatedAt'] instanceof DateTimeInterface) ? $task['UpdatedAt']->getTimestamp() : 0;
            if ($dbUpdatedTs > 0 && $googleUpdatedTs > 0 && $dbUpdatedTs > ($googleUpdatedTs + 5)) {
                $tasksToPropagate[$matchedTaskId] = true;
                continue;
            }

            sqlsrv_query(
                $conn,
                "UPDATE Tasks SET Title = ?, Description = ?, DueDate = ?, UpdatedAt = GETDATE() WHERE Id = ?",
                array($newTitle, $newDesc, $newDueDate, $matchedTaskId)
            );

            $etag = (string)($event['etag'] ?? '');
            $htmlLink = (string)($event['htmlLink'] ?? '');
            if ($mapping) {
                sqlsrv_query(
                    $conn,
                    "UPDATE TaskCalendarEvents SET LastSyncedHash = ?, GoogleEtag = ?, HtmlLink = ?, SyncStatus = 'synced', LastError = NULL, LastPulledAt = GETDATE() WHERE Id = ?",
                    array($incomingHash, $etag, $htmlLink, $mapping['Id'])
                );
            }
            $tasksToPropagate[$matchedTaskId] = true;
            $pulled['updated']++;
        } else {
            // Unlinked Google Calendar event: only import as a new Task if user selected dedicated 'BVA Tasks' calendar
            if ($calendarMode === 'dedicated' && $eventStatus === 'confirmed' && !empty($event['summary'])) {
                $newTitle = trim((string)$event['summary']);
                $newDesc = (string)($event['description'] ?? '');
                $newDueDate = gcalExtractDueDateFromEvent($event);

                $insSql = "INSERT INTO Tasks (Title, Description, Status, Priority, DueDate, CreatedByUserId, AssignedToUserId, UpdatedAt)
                           OUTPUT CAST(INSERTED.Id AS NVARCHAR(36)) as Id
                           VALUES (?, ?, 'Pending', 'Medium', ?, ?, ?, GETDATE())";
                $insStmt = sqlsrv_query($conn, $insSql, array($newTitle, $newDesc, $newDueDate, $uid, $uid));
                if ($insStmt && $insRow = sqlsrv_fetch_array($insStmt, SQLSRV_FETCH_ASSOC)) {
                    $newTaskId = trim((string)$insRow['Id']);
                    sqlsrv_query($conn, "INSERT INTO TaskAssignments (TaskId, UserId) VALUES (?, ?)", array($newTaskId, $uid));

                    $newHash = gcalComputeSyncHash($newTitle, $newDesc, $newDueDate, 'Medium');
                    $etag = (string)($event['etag'] ?? '');
                    $htmlLink = (string)($event['htmlLink'] ?? '');
                    sqlsrv_query(
                        $conn,
                        "INSERT INTO TaskCalendarEvents (TaskId, UserId, CalendarId, GoogleEventId, GoogleEtag, HtmlLink, LastSyncedHash, SyncStatus, LastPulledAt)
                         VALUES (?, ?, ?, ?, ?, ?, ?, 'synced', GETDATE())",
                        array($newTaskId, $uid, $calendarId, $googleEventId, $etag, $htmlLink, $newHash)
                    );

                    // Tag the event in Google Calendar with extendedProperties so future syncs know its appTaskId
                    $patchUrl = 'https://www.googleapis.com/calendar/v3/calendars/' . rawurlencode($calendarId) . '/events/' . rawurlencode($googleEventId);
                    gcalHttpRequest(
                        'PATCH',
                        $patchUrl,
                        array('Authorization: Bearer ' . $accessToken, 'Content-Type: application/json'),
                        json_encode(array(
                            'extendedProperties' => array(
                                'private' => array(
                                    'appSource' => 'bva-drive',
                                    'appTaskId' => (string)$newTaskId,
                                    'appPriority' => 'Medium'
                                )
                            )
                        )),
                        6
                    );

                    $pulled['created']++;
                }
            }
        }
    }

    // Propagate pulled task updates to co-assignees / creator
    foreach (array_keys($tasksToPropagate) as $propTaskId) {
        gcalSyncTask($conn, $propTaskId);
    }

    // Push any active tasks with DueDate for this user that don't yet have a synced mapping
    $pushedCount = 0;
    if ($pushMissingTasks) {
        $scope = strtolower(trim((string)($connRow['SyncScope'] ?? 'all')));
        $ownerClause = ($scope === 'assigned')
            ? "(t.AssignedToUserId = ? OR EXISTS (SELECT 1 FROM TaskAssignments ta WHERE ta.TaskId = t.Id AND ta.UserId = ?))"
            : "(t.CreatedByUserId = ? OR t.AssignedToUserId = ? OR EXISTS (SELECT 1 FROM TaskAssignments ta WHERE ta.TaskId = t.Id AND ta.UserId = ?))";
        $ownerParams = ($scope === 'assigned') ? array($uid, $uid) : array($uid, $uid, $uid);

        $compPlaceholders = implode(',', array_fill(0, count($completedIds), '?'));
        $pushSql = "SELECT CAST(t.Id AS NVARCHAR(36)) as Id
                    FROM Tasks t
                    LEFT JOIN TaskCalendarEvents tce ON t.Id = tce.TaskId AND tce.UserId = ?
                    WHERE $ownerClause
                      AND t.DueDate IS NOT NULL
                      AND t.Status NOT IN ($compPlaceholders)
                      AND (tce.Id IS NULL OR tce.SyncStatus <> 'synced' OR tce.CalendarId <> ?)";
        $pushParams = array_merge(array($uid), $ownerParams, $completedIds, array($calendarId));

        $pushStmt = sqlsrv_query($conn, $pushSql, $pushParams);
        if ($pushStmt) {
            while ($pRow = sqlsrv_fetch_array($pushStmt, SQLSRV_FETCH_ASSOC)) {
                gcalSyncTask($conn, trim((string)$pRow['Id']));
                $pushedCount++;
            }
        }
    }

    // Persist new syncToken and LastSyncedAt
    $nowStr = (new DateTimeImmutable())->format('Y-m-d H:i:s');
    if ($nextSyncToken !== null) {
        sqlsrv_query(
            $conn,
            "UPDATE GoogleCalendarConnections SET SyncToken = ?, LastSyncedAt = GETDATE(), LastError = NULL, UpdatedAt = GETDATE() WHERE UserId = ?",
            array($nextSyncToken, $uid)
        );
    } else {
        sqlsrv_query(
            $conn,
            "UPDATE GoogleCalendarConnections SET LastSyncedAt = GETDATE(), LastError = NULL, UpdatedAt = GETDATE() WHERE UserId = ?",
            array($uid)
        );
    }

    return array(
        'status' => 'success',
        'pulled' => $pulled,
        'pushed' => $pushedCount,
        'lastSyncedAt' => $nowStr
    );
}
?>
