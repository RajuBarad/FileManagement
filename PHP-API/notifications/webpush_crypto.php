<?php
// PHP-API/notifications/webpush_crypto.php
// Pure-PHP W3C Web Push (RFC 8292 VAPID ES256 + RFC 8291 aes128gcm) without external libraries.

function webpushEnsureSchema($conn) {
    static $checked = false;
    if ($checked || !$conn) {
        return;
    }

    $queries = array(
        "IF COL_LENGTH('Notifications', 'RelatedId') IS NULL
         BEGIN
             ALTER TABLE Notifications ADD RelatedId UNIQUEIDENTIFIER NULL;
         END",
        "IF COL_LENGTH('Notifications', 'ActionUrl') IS NULL
         BEGIN
             ALTER TABLE Notifications ADD ActionUrl NVARCHAR(500) NULL;
         END",
        "IF COL_LENGTH('Notifications', 'CreatedByUserId') IS NULL
         BEGIN
             ALTER TABLE Notifications ADD CreatedByUserId INT NULL;
         END",
        "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[PushSubscriptions]') AND type in (N'U'))
         BEGIN
             CREATE TABLE PushSubscriptions (
                 Id INT IDENTITY(1,1) PRIMARY KEY,
                 UserId INT NOT NULL,
                 Endpoint NVARCHAR(1000) NOT NULL,
                 EndpointHash VARCHAR(64) NOT NULL,
                 P256dh NVARCHAR(255) NOT NULL,
                 Auth NVARCHAR(255) NOT NULL,
                 ContentEncoding NVARCHAR(30) DEFAULT 'aes128gcm',
                 UserAgent NVARCHAR(300) NULL,
                 DeviceLabel NVARCHAR(120) NULL,
                 IsActive BIT DEFAULT 1,
                 CreatedAt DATETIME DEFAULT GETDATE(),
                 LastUsedAt DATETIME NULL,
                 LastError NVARCHAR(500) NULL,
                 FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE,
                 CONSTRAINT UQ_PushSub_User_Endpoint UNIQUE (UserId, EndpointHash)
             );
             CREATE INDEX IX_PushSubscriptions_UserId ON PushSubscriptions (UserId);
         END",
        "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[PushSettings]') AND type in (N'U'))
         BEGIN
             CREATE TABLE PushSettings (
                 Id INT IDENTITY(1,1) PRIMARY KEY,
                 SettingKey NVARCHAR(100) NOT NULL UNIQUE,
                 SettingValue NVARCHAR(MAX) NOT NULL,
                 UpdatedAt DATETIME DEFAULT GETDATE()
             );
         END"
    );

    foreach ($queries as $sql) {
        @sqlsrv_query($conn, $sql);
    }
    $checked = true;
}

function webpushBase64UrlEncode($data) {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function webpushBase64UrlDecode($data) {
    $remainder = strlen($data) % 4;
    if ($remainder) {
        $data .= str_repeat('=', 4 - $remainder);
    }
    return base64_decode(strtr($data, '-_', '+/'));
}

function webpushOpenSslArgs() {
    $candidates = array(
        getenv('OPENSSL_CONF') ?: '',
        'C:/xampp/php/extras/openssl/openssl.cnf',
        'C:/xampp/apache/conf/openssl.cnf',
        '/etc/ssl/openssl.cnf'
    );
    foreach ($candidates as $path) {
        if ($path !== '' && @file_exists($path)) {
            return array('config' => $path);
        }
    }
    return array();
}

function webpushGenerateP256KeyPair() {
    $args = array_merge(array(
        'curve_name' => 'prime256v1',
        'private_key_type' => OPENSSL_KEYTYPE_EC
    ), webpushOpenSslArgs());

    $res = @openssl_pkey_new($args);
    if (!$res) {
        throw new RuntimeException('Unable to generate EC P-256 keypair via OpenSSL.');
    }

    $privatePem = '';
    if (!@openssl_pkey_export($res, $privatePem, null, webpushOpenSslArgs())) {
        throw new RuntimeException('Unable to export EC private key PEM.');
    }

    $details = openssl_pkey_get_details($res);
    if (!isset($details['ec']['x']) || !isset($details['ec']['y'])) {
        throw new RuntimeException('Unable to read EC public coordinates.');
    }

    $x = str_pad($details['ec']['x'], 32, "\x00", STR_PAD_LEFT);
    $y = str_pad($details['ec']['y'], 32, "\x00", STR_PAD_LEFT);
    $rawPublic65 = "\x04" . $x . $y;

    return array(
        'resource' => $res,
        'privatePem' => $privatePem,
        'publicRaw65' => $rawPublic65,
        'publicBase64Url' => webpushBase64UrlEncode($rawPublic65)
    );
}

function webpushRawPublic65ToPem($rawPub65) {
    if (strlen($rawPub65) !== 65 || $rawPub65[0] !== "\x04") {
        throw new InvalidArgumentException('Invalid uncompressed P-256 public key.');
    }
    // ASN.1 SubjectPublicKeyInfo header for prime256v1 (OID 1.2.840.10045.2.1 + 1.2.840.10045.3.1.7)
    $spkiPrefix = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200');
    $der = $spkiPrefix . $rawPub65;
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
}

function webpushDerSignatureToRaw64($der) {
    if (strlen($der) < 8 || ord($der[0]) !== 0x30) {
        throw new RuntimeException('Invalid DER ECDSA signature.');
    }
    $offset = 2;
    if ((ord($der[1]) & 0x80) !== 0) {
        $lenBytes = ord($der[1]) & 0x7f;
        $offset = 2 + $lenBytes;
    }

    if (ord($der[$offset]) !== 0x02) {
        throw new RuntimeException('Invalid DER R integer.');
    }
    $rLen = ord($der[$offset + 1]);
    $r = substr($der, $offset + 2, $rLen);
    $offset += 2 + $rLen;

    if (ord($der[$offset]) !== 0x02) {
        throw new RuntimeException('Invalid DER S integer.');
    }
    $sLen = ord($der[$offset + 1]);
    $s = substr($der, $offset + 2, $sLen);

    $r = str_pad(ltrim($r, "\x00"), 32, "\x00", STR_PAD_LEFT);
    $s = str_pad(ltrim($s, "\x00"), 32, "\x00", STR_PAD_LEFT);
    if (strlen($r) > 32) $r = substr($r, -32);
    if (strlen($s) > 32) $s = substr($s, -32);

    return $r . $s;
}

function webpushCreateVapidJwt($endpoint, $subject, $privatePem) {
    $parts = parse_url($endpoint);
    if (!$parts || empty($parts['scheme']) || empty($parts['host'])) {
        throw new InvalidArgumentException('Invalid push endpoint URL.');
    }
    $aud = $parts['scheme'] . '://' . $parts['host'];
    if (!empty($parts['port'])) {
        $aud .= ':' . $parts['port'];
    }

    $header = webpushBase64UrlEncode(json_encode(array('typ' => 'JWT', 'alg' => 'ES256')));
    $claims = webpushBase64UrlEncode(json_encode(array(
        'aud' => $aud,
        'exp' => time() + 43200,
        'sub' => $subject
    )));

    $signingInput = $header . '.' . $claims;
    $privKey = openssl_pkey_get_private($privatePem);
    if (!$privKey) {
        throw new RuntimeException('Invalid VAPID private PEM.');
    }

    $derSig = '';
    if (!openssl_sign($signingInput, $derSig, $privKey, OPENSSL_ALGO_SHA256)) {
        throw new RuntimeException('Failed to sign VAPID JWT.');
    }

    $rawSig = webpushDerSignatureToRaw64($derSig);
    return $signingInput . '.' . webpushBase64UrlEncode($rawSig);
}

/**
 * Encrypts a notification JSON string using RFC 8291 (aes128gcm content coding).
 */
function webpushEncryptPayload($payloadJson, $clientPublicBase64Url, $clientAuthBase64Url) {
    $uaPublic = webpushBase64UrlDecode($clientPublicBase64Url);
    $authSecret = webpushBase64UrlDecode($clientAuthBase64Url);

    if (strlen($uaPublic) !== 65 || $uaPublic[0] !== "\x04") {
        throw new InvalidArgumentException('Invalid client p256dh key.');
    }
    if (strlen($authSecret) !== 16) {
        throw new InvalidArgumentException('Invalid client auth secret.');
    }

    $uaPubPem = webpushRawPublic65ToPem($uaPublic);
    $uaPubKey = openssl_pkey_get_public($uaPubPem);
    if (!$uaPubKey) {
        throw new RuntimeException('Failed to load client EC public key.');
    }

    $asKeyPair = webpushGenerateP256KeyPair();
    $ecdhSecret = @openssl_pkey_derive($uaPubKey, $asKeyPair['resource'], 32);
    if ($ecdhSecret === false || strlen($ecdhSecret) !== 32) {
        throw new RuntimeException('Failed to derive ECDH shared secret.');
    }

    $salt = random_bytes(16);
    $keyInfo = "WebPush: info\x00" . $uaPublic . $asKeyPair['publicRaw65'];
    $ikm = hash_hkdf('sha256', $ecdhSecret, 32, $keyInfo, $authSecret);
    $cek = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\x00", $salt);
    $nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\x00", $salt);

    $paddedPlaintext = $payloadJson . "\x02";
    $tag = '';
    $ciphertext = openssl_encrypt($paddedPlaintext, 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag, '', 16);
    if ($ciphertext === false || strlen($tag) !== 16) {
        throw new RuntimeException('AES-128-GCM encryption failed.');
    }

    $asPub = $asKeyPair['publicRaw65'];
    $header = $salt . pack('N', 4096) . chr(strlen($asPub)) . $asPub;
    return $header . $ciphertext . $tag;
}

function webpushGetOrCreateVapidKeys($conn) {
    webpushEnsureSchema($conn);

    $sql = "SELECT SettingKey, SettingValue FROM PushSettings WHERE SettingKey IN ('vapid_public_key', 'vapid_private_pem', 'vapid_subject')";
    $stmt = sqlsrv_query($conn, $sql);
    $settings = array();
    if ($stmt !== false) {
        while ($row = sqlsrv_fetch_array($stmt, SQLSRV_FETCH_ASSOC)) {
            $settings[$row['SettingKey']] = $row['SettingValue'];
        }
    }

    if (!empty($settings['vapid_public_key']) && !empty($settings['vapid_private_pem'])) {
        return array(
            'publicKey' => $settings['vapid_public_key'],
            'privatePem' => $settings['vapid_private_pem'],
            'subject' => !empty($settings['vapid_subject']) ? $settings['vapid_subject'] : 'mailto:notifications@localhost.local'
        );
    }

    $pair = webpushGenerateP256KeyPair();
    $subject = 'mailto:notifications@localhost.local';

    $upsertSql = "IF EXISTS (SELECT 1 FROM PushSettings WHERE SettingKey = ?)
                  BEGIN
                      UPDATE PushSettings SET SettingValue = ?, UpdatedAt = GETDATE() WHERE SettingKey = ?
                  END
                  ELSE
                  BEGIN
                      INSERT INTO PushSettings (SettingKey, SettingValue, UpdatedAt) VALUES (?, ?, GETDATE())
                  END";

    $entries = array(
        'vapid_public_key' => $pair['publicBase64Url'],
        'vapid_private_pem' => $pair['privatePem'],
        'vapid_subject' => $subject
    );

    foreach ($entries as $key => $val) {
        sqlsrv_query($conn, $upsertSql, array($key, $val, $key, $key, $val));
    }

    return array(
        'publicKey' => $pair['publicBase64Url'],
        'privatePem' => $pair['privatePem'],
        'subject' => $subject
    );
}

function webpushResolveCaInfo() {
    $candidates = array(
        ini_get('curl.cainfo') ?: '',
        ini_get('openssl.cafile') ?: '',
        __DIR__ . '/cacert.pem',
        'C:/xampp/apache/bin/curl-ca-bundle.crt',
        '/etc/ssl/certs/ca-certificates.crt',
        '/etc/pki/tls/certs/ca-bundle.crt'
    );
    foreach ($candidates as $path) {
        if ($path !== '' && @is_file($path) && @is_readable($path)) {
            return $path;
        }
    }
    return null;
}

function webpushSendToUser($conn, $userId, array $payload) {
    if (!$conn || !function_exists('curl_init') || !function_exists('openssl_pkey_derive')) {
        return array('sent' => 0, 'failed' => 0, 'lastError' => 'Required PHP curl or OpenSSL extensions are unavailable.', 'skipped' => true);
    }

    webpushEnsureSchema($conn);

    $subSql = "SELECT Id, Endpoint, P256dh, Auth FROM PushSubscriptions WHERE UserId = ? AND IsActive = 1";
    $subStmt = sqlsrv_query($conn, $subSql, array(intval($userId)));
    if ($subStmt === false) {
        return array('sent' => 0, 'failed' => 0, 'lastError' => null);
    }

    $subs = array();
    while ($row = sqlsrv_fetch_array($subStmt, SQLSRV_FETCH_ASSOC)) {
        $subs[] = $row;
    }

    if (empty($subs)) {
        return array('sent' => 0, 'failed' => 0, 'lastError' => null);
    }

    try {
        $vapid = webpushGetOrCreateVapidKeys($conn);
    } catch (Throwable $e) {
        error_log('VAPID initialization failed: ' . $e->getMessage());
        return array('sent' => 0, 'failed' => count($subs), 'lastError' => $e->getMessage());
    }

    $payloadJson = json_encode($payload, JSON_UNESCAPED_UNICODE);
    $caInfo = webpushResolveCaInfo();
    $sent = 0;
    $failed = 0;
    $lastError = null;

    foreach ($subs as $sub) {
        try {
            $body = webpushEncryptPayload($payloadJson, $sub['P256dh'], $sub['Auth']);
            $jwt = webpushCreateVapidJwt($sub['Endpoint'], $vapid['subject'], $vapid['privatePem']);

            $ch = curl_init($sub['Endpoint']);
            $curlOpts = array(
                CURLOPT_POST => true,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_POSTFIELDS => $body,
                CURLOPT_CONNECTTIMEOUT => 5,
                CURLOPT_TIMEOUT => 10,
                CURLOPT_SSL_VERIFYPEER => true,
                CURLOPT_SSL_VERIFYHOST => 2,
                CURLOPT_HTTPHEADER => array(
                    'Authorization: vapid t=' . $jwt . ', k=' . $vapid['publicKey'],
                    'Content-Type: application/octet-stream',
                    'Content-Encoding: aes128gcm',
                    'TTL: 86400',
                    'Urgency: high',
                    'Expect:'
                )
            );
            if ($caInfo !== null) {
                $curlOpts[CURLOPT_CAINFO] = $caInfo;
            }
            curl_setopt_array($ch, $curlOpts);

            $resp = curl_exec($ch);
            $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $curlErr = curl_error($ch);
            curl_close($ch);

            if ($httpCode >= 200 && $httpCode < 300) {
                $sent++;
                @sqlsrv_query($conn, "UPDATE PushSubscriptions SET LastUsedAt = GETDATE(), LastError = NULL WHERE Id = ?", array($sub['Id']));
            } else if ($httpCode === 404 || $httpCode === 410) {
                $failed++;
                $lastError = "HTTP $httpCode Gone";
                @sqlsrv_query($conn, "UPDATE PushSubscriptions SET IsActive = 0, LastError = ? WHERE Id = ?", array($lastError, $sub['Id']));
            } else {
                $failed++;
                $errMsg = $curlErr ? $curlErr : ("HTTP $httpCode: " . substr((string)$resp, 0, 200));
                $lastError = substr($errMsg, 0, 490);
                @sqlsrv_query($conn, "UPDATE PushSubscriptions SET LastError = ? WHERE Id = ?", array($lastError, $sub['Id']));
            }
        } catch (Throwable $e) {
            $failed++;
            $lastError = substr($e->getMessage(), 0, 490);
            @sqlsrv_query($conn, "UPDATE PushSubscriptions SET LastError = ? WHERE Id = ?", array($lastError, $sub['Id']));
        }
    }

    return array('sent' => $sent, 'failed' => $failed, 'lastError' => $lastError);
}
?>
