try {
  importScripts('./ngsw-worker.js');
} catch (err) {
  // ngsw-worker.js is only generated in production builds; dev mode still uses push handlers below.
}

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function (event) {
  if (!event.data) return;

  var data = {};
  try {
    data = event.data.json();
  } catch (e) {
    data = { title: 'Notification', body: event.data.text() };
  }

  var scope = (self.registration && self.registration.scope) ? self.registration.scope : self.location.origin + '/';
  var resolveAsset = function (rel) {
    try {
      return new URL(rel, scope).href;
    } catch (e) {
      return rel;
    }
  };

  var title = data.title || 'Notification';
  var options = {
    body: data.body || data.message || '',
    icon: resolveAsset(data.icon || 'icons/icon-192x192.png'),
    badge: resolveAsset('icons/icon-72x72.png'),
    tag: data.tag || ('notif-' + (data.id || Date.now())),
    renotify: true,
    data: {
      id: data.id || null,
      type: data.type || 'Info',
      referenceId: data.referenceId || null,
      relatedId: data.relatedId || null,
      actionUrl: data.actionUrl || '/dashboard'
    }
  };

  event.waitUntil(
    self.registration.showNotification(title, options).then(function () {
      return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clients) {
        clients.forEach(function (client) {
          client.postMessage({ type: 'PUSH_RECEIVED', notification: data });
        });
      });
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var notifData = (event.notification && event.notification.data) ? event.notification.data : {};
  var targetUrl = notifData.actionUrl || '/dashboard';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clients) {
      for (var i = 0; i < clients.length; i++) {
        var client = clients[i];
        if ('focus' in client) {
          return client.focus().then(function () {
            client.postMessage({ type: 'NOTIFICATION_CLICKED', data: notifData });
          });
        }
      }
      if (self.clients.openWindow) {
        var scope = (self.registration && self.registration.scope) ? self.registration.scope : self.location.origin + '/';
        var cleanPath = targetUrl.indexOf('/#') === 0 ? targetUrl.substring(2) : targetUrl;
        var normalizedPath = cleanPath.charAt(0) === '/' ? cleanPath : ('/' + cleanPath);
        var hashUrl = new URL('#' + normalizedPath, scope).href;
        return self.clients.openWindow(hashUrl);
      }
    })
  );
});
