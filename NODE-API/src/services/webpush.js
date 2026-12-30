const crypto = require('crypto');
const webPush = require('web-push');
const { query } = require('../config/db');
const { safeInt } = require('../utils/helpers');

let schemaChecked = false;

async function webpushEnsureSchema() {
  if (schemaChecked) return;
  const queries = [
    `IF COL_LENGTH('Notifications', 'RelatedId') IS NULL
     BEGIN
         ALTER TABLE Notifications ADD RelatedId UNIQUEIDENTIFIER NULL;
     END`,
    `IF COL_LENGTH('Notifications', 'ActionUrl') IS NULL
     BEGIN
         ALTER TABLE Notifications ADD ActionUrl NVARCHAR(500) NULL;
     END`,
    `IF COL_LENGTH('Notifications', 'CreatedByUserId') IS NULL
     BEGIN
         ALTER TABLE Notifications ADD CreatedByUserId INT NULL;
     END`,
    `IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[PushSubscriptions]') AND type in (N'U'))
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
     END`,
    `IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[PushSettings]') AND type in (N'U'))
     BEGIN
         CREATE TABLE PushSettings (
             Id INT IDENTITY(1,1) PRIMARY KEY,
             SettingKey NVARCHAR(100) NOT NULL UNIQUE,
             SettingValue NVARCHAR(MAX) NOT NULL,
             UpdatedAt DATETIME DEFAULT GETDATE()
         );
     END`
  ];
  for (const sql of queries) {
    try {
      await query(sql);
    } catch (_) {
      // Schema already exists or non-fatal permission restriction
    }
  }
  schemaChecked = true;
}

/**
 * Converts a PEM-encoded EC P-256 private key (saved by PHP openssl_pkey_export)
 * into the base64url raw 32-byte scalar `d` expected by `web-push`.
 */
function privatePemToVapidPrivateKey(privatePem) {
  const keyObj = crypto.createPrivateKey(privatePem);
  const jwk = keyObj.export({ format: 'jwk' });
  if (!jwk || !jwk.d) {
    throw new Error('Unable to extract EC private scalar from VAPID PEM.');
  }
  return jwk.d;
}

async function upsertPushSetting(key, value) {
  await query(
    `IF EXISTS (SELECT 1 FROM PushSettings WHERE SettingKey = ?)
     BEGIN
         UPDATE PushSettings SET SettingValue = ?, UpdatedAt = GETDATE() WHERE SettingKey = ?
     END
     ELSE
     BEGIN
         INSERT INTO PushSettings (SettingKey, SettingValue, UpdatedAt) VALUES (?, ?, GETDATE())
     END`,
    [key, value, key, key, value]
  );
}

async function getOrCreateVapidKeys() {
  await webpushEnsureSchema();
  const res = await query(
    "SELECT SettingKey, SettingValue FROM PushSettings WHERE SettingKey IN ('vapid_public_key', 'vapid_private_pem', 'vapid_subject')"
  );
  const map = {};
  for (const row of res.recordset || []) {
    map[row.SettingKey] = row.SettingValue;
  }

  if (map.vapid_public_key && map.vapid_private_pem) {
    return {
      publicKey: String(map.vapid_public_key),
      privatePem: String(map.vapid_private_pem),
      privateKeyBase64Url: privatePemToVapidPrivateKey(String(map.vapid_private_pem)),
      subject: map.vapid_subject ? String(map.vapid_subject) : 'mailto:notifications@localhost.local'
    };
  }

  // Generate fresh P-256 keypair and store in the exact same PEM format PHP expects
  const { publicKey: pubObj, privateKey: privObj } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1'
  });
  const privatePem = privObj.export({ type: 'pkcs8', format: 'pem' });
  const pubJwk = pubObj.export({ format: 'jwk' });
  const privJwk = privObj.export({ format: 'jwk' });

  const x = Buffer.from(pubJwk.x, 'base64url');
  const y = Buffer.from(pubJwk.y, 'base64url');
  const rawPub65 = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.concat([Buffer.alloc(Math.max(0, 32 - x.length)), x]).subarray(-32),
    Buffer.concat([Buffer.alloc(Math.max(0, 32 - y.length)), y]).subarray(-32)
  ]);
  const publicKey = rawPub65.toString('base64url');
  const subject = 'mailto:notifications@localhost.local';

  await upsertPushSetting('vapid_public_key', publicKey);
  await upsertPushSetting('vapid_private_pem', privatePem);
  await upsertPushSetting('vapid_subject', subject);

  return {
    publicKey,
    privatePem,
    privateKeyBase64Url: privJwk.d,
    subject
  };
}

async function sendToUser(userId, payloadObj) {
  const result = { sent: 0, failed: 0, lastError: null };
  try {
    await webpushEnsureSchema();
    const uid = safeInt(userId, 0);
    if (uid <= 0) return result;

    const subRes = await query(
      `SELECT Id, Endpoint, P256dh, Auth, ContentEncoding
       FROM PushSubscriptions
       WHERE UserId = ? AND IsActive = 1`,
      [uid]
    );
    const subs = subRes.recordset || [];
    if (subs.length === 0) return result;

    const vapid = await getOrCreateVapidKeys();
    const payloadStr = JSON.stringify(payloadObj);

    for (const sub of subs) {
      const pushSubscription = {
        endpoint: sub.Endpoint,
        keys: {
          p256dh: sub.P256dh,
          auth: sub.Auth
        }
      };

      try {
        await webPush.sendNotification(pushSubscription, payloadStr, {
          vapidDetails: {
            subject: vapid.subject,
            publicKey: vapid.publicKey,
            privateKey: vapid.privateKeyBase64Url
          },
          contentEncoding: sub.ContentEncoding || 'aes128gcm',
          TTL: 86400
        });
        result.sent++;
        await query(
          'UPDATE PushSubscriptions SET LastUsedAt = GETDATE(), LastError = NULL WHERE Id = ?',
          [sub.Id]
        );
      } catch (err) {
        result.failed++;
        const statusCode = err?.statusCode || 0;
        const msg = String(err?.body || err?.message || 'Push send failed').slice(0, 490);
        result.lastError = msg;

        if (statusCode === 404 || statusCode === 410) {
          await query(
            'UPDATE PushSubscriptions SET IsActive = 0, LastError = ? WHERE Id = ?',
            [msg, sub.Id]
          );
        } else {
          await query(
            'UPDATE PushSubscriptions SET LastError = ? WHERE Id = ?',
            [msg, sub.Id]
          );
        }
      }
    }
  } catch (err) {
    result.lastError = String(err?.message || err).slice(0, 490);
  }
  return result;
}

module.exports = {
  webpushEnsureSchema,
  privatePemToVapidPrivateKey,
  getOrCreateVapidKeys,
  sendToUser
};
