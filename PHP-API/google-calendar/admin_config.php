<?php
// PHP-API/google-calendar/admin_config.php
include_once '../config/db.php';
include_once __DIR__ . '/GoogleCalendarService.php';
include_once '../services/ActivityLogger.php';

gcalEnsureSchema($conn);
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $user = gcalRequireAuthUser($conn);
    $cfg = gcalGetOAuthConfig($conn);

    if ($user['role'] === 'admin') {
        $secret = $cfg['clientSecret'];
        $maskedSecret = '';
        if ($secret !== '') {
            $len = strlen($secret);
            $maskedSecret = $len > 8
                ? str_repeat('*', $len - 4) . substr($secret, -4)
                : str_repeat('*', $len);
        }
        echo json_encode(array(
            'status' => 'success',
            'enabled' => $cfg['enabled'],
            'configured' => $cfg['configured'],
            'clientId' => $cfg['clientId'],
            'hasClientSecret' => ($secret !== ''),
            'maskedClientSecret' => $maskedSecret,
            'redirectUri' => $cfg['redirectUri'],
            'defaultRedirectUri' => $cfg['defaultRedirectUri']
        ));
    } else {
        echo json_encode(array(
            'status' => 'success',
            'enabled' => $cfg['enabled'],
            'configured' => $cfg['configured'],
            'redirectUri' => $cfg['redirectUri']
        ));
    }
    exit;
}

if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        $data = array();
    }

    $admin = gcalRequireAdminUser($conn, $data);

    $toggleOnly = !empty($data['toggleOnly']);
    $hasEnabled = array_key_exists('enabled', $data);
    $enabledVal = $hasEnabled ? ((bool)$data['enabled'] ? '1' : '0') : null;

    if ($toggleOnly && $hasEnabled) {
        gcalSetSetting($conn, 'google_calendar_enabled', $enabledVal);
        logUserActivity(
            $conn,
            $admin['id'],
            'Tasks',
            'Toggle Google Calendar Integration',
            'Google Calendar Integration',
            null,
            ($enabledVal === '1' ? 'Enabled' : 'Disabled') . ' Google Calendar integration'
        );
        $updated = gcalGetOAuthConfig($conn);
        echo json_encode(array(
            'status' => 'success',
            'enabled' => $updated['enabled'],
            'configured' => $updated['configured'],
            'clientId' => $updated['clientId'],
            'hasClientSecret' => ($updated['clientSecret'] !== ''),
            'redirectUri' => $updated['redirectUri'],
            'defaultRedirectUri' => $updated['defaultRedirectUri'],
            'message' => $updated['enabled'] ? 'Google Calendar integration enabled.' : 'Google Calendar integration disabled.'
        ));
        exit;
    }

    $clientId = isset($data['clientId']) ? trim((string)$data['clientId']) : '';
    $clientSecret = isset($data['clientSecret']) ? trim((string)$data['clientSecret']) : '';
    $redirectUri = isset($data['redirectUri']) ? trim((string)$data['redirectUri']) : '';

    if ($clientId === '') {
        http_response_code(400);
        echo json_encode(array('message' => 'Google OAuth Client ID is required.'));
        exit;
    }

    $existingSecret = trim(gcalGetSetting($conn, 'google_oauth_client_secret', ''));
    if ($clientSecret === '' && $existingSecret === '') {
        http_response_code(400);
        echo json_encode(array('message' => 'Google OAuth Client Secret is required.'));
        exit;
    }

    gcalSetSetting($conn, 'google_oauth_client_id', $clientId);
    if ($clientSecret !== '') {
        gcalSetSetting($conn, 'google_oauth_client_secret', $clientSecret);
    }
    gcalSetSetting($conn, 'google_oauth_redirect_uri', $redirectUri);
    if ($hasEnabled) {
        gcalSetSetting($conn, 'google_calendar_enabled', $enabledVal);
    }

    logUserActivity(
        $conn,
        $admin['id'],
        'Tasks',
        'Update Google Calendar OAuth Config',
        'Google Calendar Integration',
        null,
        'Updated Google Calendar OAuth client configuration'
    );

    $updated = gcalGetOAuthConfig($conn);
    echo json_encode(array(
        'status' => 'success',
        'enabled' => $updated['enabled'],
        'configured' => $updated['configured'],
        'clientId' => $updated['clientId'],
        'hasClientSecret' => ($updated['clientSecret'] !== ''),
        'redirectUri' => $updated['redirectUri'],
        'defaultRedirectUri' => $updated['defaultRedirectUri'],
        'message' => 'Google Calendar OAuth configuration saved.'
    ));
    exit;
}

http_response_code(405);
echo json_encode(array('message' => 'Method not allowed.'));
?>
