<?php
include_once __DIR__ . '/webpush_crypto.php';

function resolveNotificationActionUrl($type, $referenceId = null, $relatedId = null, $explicitActionUrl = null) {
    if (!empty($explicitActionUrl)) {
        return $explicitActionUrl;
    }

    switch ($type) {
        case 'TaskAssignment':
            return $referenceId ? '/tasks?openTaskId=' . rawurlencode((string)$referenceId) : '/tasks';
        case 'TaskReminderTomorrow':
        case 'TaskReminderToday':
            return $referenceId ? '/masters/application?openTaskId=' . rawurlencode((string)$referenceId) : '/masters/application';
        case 'Task':
            return $referenceId ? '/tasks?openTaskId=' . rawurlencode((string)$referenceId) : '/tasks';
        case 'FolderShare':
            $id = $relatedId ?: $referenceId;
            return $id ? '/files/' . rawurlencode((string)$id) : '/files';
        case 'FileShare':
            return '/shared';
        case 'UnlockAlert':
            return '/files';
        default:
            return '/dashboard';
    }
}

/**
 * Inserts a persistent notification row and immediately dispatches W3C Web Push to all active devices of $userId.
 */
function createNotification($conn, $userId, $title, $message, $type, $referenceId = null, $relatedId = null, $actionUrl = null, $createdByUserId = null, $dispatchPush = true, &$pushResult = null) {
    if (!$conn || !$userId) {
        return null;
    }

    webpushEnsureSchema($conn);

    $intRefId = null;
    $guidRelatedId = $relatedId ? (string)$relatedId : null;

    if ($referenceId !== null && $referenceId !== '') {
        if (is_numeric($referenceId)) {
            $intRefId = intval($referenceId);
        } else if ($guidRelatedId === null) {
            // File/Folder/Task UUIDs belong in RelatedId (UNIQUEIDENTIFIER) rather than INT ReferenceId
            $guidRelatedId = (string)$referenceId;
        }
    }

    $resolvedActionUrl = resolveNotificationActionUrl($type, $intRefId ?: $guidRelatedId, $guidRelatedId, $actionUrl);

    $sql = "INSERT INTO Notifications (UserId, Title, Message, Type, ReferenceId, RelatedId, ActionUrl, CreatedByUserId, IsRead, CreatedAt)
            OUTPUT INSERTED.Id
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, GETDATE())";
    $params = array(
        intval($userId),
        $title,
        $message,
        $type,
        $intRefId,
        $guidRelatedId,
        $resolvedActionUrl,
        $createdByUserId ? intval($createdByUserId) : null
    );

    $stmt = sqlsrv_query($conn, $sql, $params);
    $insertedId = null;
    if ($stmt === false) {
        error_log(print_r(sqlsrv_errors(), true));
        return null;
    }

    if ($row = sqlsrv_fetch_array($stmt, SQLSRV_FETCH_ASSOC)) {
        $insertedId = (int)$row['Id'];
    }

    if ($dispatchPush) {
        $pushPayload = array(
            'id' => $insertedId,
            'title' => $title,
            'body' => $message,
            'message' => $message,
            'type' => $type,
            'referenceId' => $intRefId,
            'relatedId' => $guidRelatedId,
            'actionUrl' => $resolvedActionUrl,
            'tag' => 'notif-' . ($insertedId ?: uniqid()),
            'createdAt' => date('Y-m-d H:i:s')
        );
        $pushResult = webpushSendToUser($conn, $userId, $pushPayload);
    }

    return $insertedId;
}
?>
